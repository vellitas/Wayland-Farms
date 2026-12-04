import type Stripe from "stripe";
import { db, and, eq, isNull, schema, sql } from "@wayland/db";
import { getStripe } from "@/lib/stripe";
import { sendOrderConfirmation, sendCartRecovery, sendNewOrderAlert } from "@/lib/email";
import { displayStamp, makeDisplayNumber } from "@/lib/order-number";
import { syncBundleStock } from "@/lib/bundles";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const sig = req.headers.get("stripe-signature");
  if (!secret || !sig) return new Response("webhook not configured", { status: 503 });

  const stripe = getStripe();
  const body = await req.text();

  let event: Stripe.Event;
  try {
    // Async variant, required in edge/worker crypto; works in Node too.
    event = await stripe.webhooks.constructEventAsync(body, sig, secret);
  } catch (err) {
    return new Response(`Invalid signature: ${(err as Error).message}`, { status: 400 });
  }

  // `completed` ≠ paid, guard on payment_status.
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    if (session.payment_status === "paid") {
      try {
        await fulfill(session.id);
      } catch (err) {
        console.error("fulfillment error:", err);
        return new Response("fulfillment error", { status: 500 }); // Stripe will retry
      }
    }
  }

  // Abandoned cart: session expired without payment → send a recovery email.
  if (event.type === "checkout.session.expired") {
    try {
      await recordAbandoned(event.data.object.id);
    } catch (err) {
      console.error("abandoned cart error:", err); // non-critical, don't force a retry
    }
  }

  return new Response("ok");
}

async function recordAbandoned(sessionId: string) {
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["line_items"] });
  if (session.payment_status === "paid") return;

  const email = session.customer_details?.email;
  const recoveryUrl = session.after_expiration?.recovery?.url ?? null;
  if (!email || !recoveryUrl) return; // no email entered / nothing to recover

  const items = session.line_items?.data ?? [];
  const summary = items.map((li) => `${li.quantity ?? 1}× ${li.description ?? "item"}`).join(", ").slice(0, 300);

  // Idempotent, only email the first time we see this expired session.
  const [row] = await db
    .insert(schema.abandonedCarts)
    .values({
      stripeSessionId: session.id,
      email,
      amountTotalCents: session.amount_total ?? 0,
      itemsSummary: summary || null,
      recoveryUrl,
    })
    .onConflictDoNothing({ target: schema.abandonedCarts.stripeSessionId })
    .returning({ id: schema.abandonedCarts.id });
  if (!row) return;

  await sendCartRecovery({ email, recoveryUrl, itemsSummary: summary, totalCents: session.amount_total ?? 0 });
  await db.update(schema.abandonedCarts).set({ emailedAt: new Date() }).where(eq(schema.abandonedCarts.id, row.id));
}

type Addr = Record<string, string | null | undefined>;

async function fulfill(sessionId: string) {
  // Idempotent: the Checkout Session id is the dedupe key.
  const existing = await db.query.orders.findFirst({
    where: eq(schema.orders.stripeSessionId, sessionId),
    columns: { id: true },
  });
  if (existing) return;

  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["line_items.data.price.product", "shipping_cost.shipping_rate"],
  });
  // What the customer actually chose at checkout (e.g. "First-Class Mail, no tracking").
  const chosenShipping = (session.shipping_cost?.shipping_rate as Stripe.ShippingRate | null | undefined)?.display_name ?? null;

  const next = await db.execute(
    sql`select coalesce(max(order_number), 1000)::int + 1 as next from orders`,
  );
  const orderNumber = Number((next as unknown as { next: number }[])[0]?.next ?? 1001);

  // Friendly display number: WF-YYMMDD-NN, NN = this day's order count (US Eastern).
  const createdAt = new Date();
  const stamp = displayStamp(createdAt);
  const seqRow = await db.execute(
    sql`select count(*)::int n from orders where to_char(created_at at time zone 'America/New_York','YYMMDD') = ${stamp}`,
  );
  const dailySeq = Number((seqRow as unknown as { n: number }[])[0]?.n ?? 0) + 1;
  const displayNumber = makeDisplayNumber(createdAt, dailySeq);

  const email = session.customer_details?.email ?? "unknown@example.com";

  // Upsert customer by email.
  const [customer] = await db
    .insert(schema.customers)
    .values({
      email,
      firstName: session.customer_details?.name?.split(" ")[0] ?? null,
    })
    .onConflictDoUpdate({ target: schema.customers.email, set: { email } })
    .returning({ id: schema.customers.id });

  // Shipping address (API has shifted this field across versions, read defensively).
  const ship =
    (session as unknown as { shipping_details?: { name?: string; address?: Addr } })
      .shipping_details ??
    (session as unknown as { collected_information?: { shipping_details?: { name?: string; address?: Addr } } })
      .collected_information?.shipping_details;
  const addr = ship?.address;
  const shippingAddress = addr
    ? {
        name: ship?.name ?? undefined,
        street1: addr.line1 ?? undefined,
        street2: addr.line2 ?? undefined,
        city: addr.city ?? undefined,
        state: addr.state ?? undefined,
        postalCode: addr.postal_code ?? undefined,
        country: addr.country ?? undefined,
      }
    : undefined;

  const [order] = await db
    .insert(schema.orders)
    .values({
      orderNumber,
      displayNumber,
      customerId: customer?.id,
      email,
      paymentStatus: "paid",
      fulfillmentStatus: "awaiting_processing",
      subtotalCents: session.amount_subtotal ?? 0,
      discountCents: session.total_details?.amount_discount ?? 0,
      taxCents: session.total_details?.amount_tax ?? 0,
      shippingCents: session.total_details?.amount_shipping ?? 0,
      totalCents: session.amount_total ?? 0,
      currency: session.currency ?? "usd",
      stripeSessionId: session.id,
      stripePaymentIntentId:
        typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null),
      shippingName: ship?.name ?? null,
      shippingAddress,
      shippingMethod: chosenShipping,
    })
    .returning({ id: schema.orders.id });

  if (!order) throw new Error("order insert failed");

  // Best-effort: a paid order from this email clears any open recovery records.
  await db
    .update(schema.abandonedCarts)
    .set({ recoveredAt: new Date() })
    .where(and(eq(schema.abandonedCarts.email, email), isNull(schema.abandonedCarts.recoveredAt)));

  const emailItems: { name: string; quantity: number; unitPriceCents: number }[] = [];
  for (const li of session.line_items?.data ?? []) {
    const product = li.price?.product as Stripe.Product | undefined;
    const meta = (product?.metadata ?? {}) as { productId?: string; sku?: string };
    const name = li.description ?? product?.name ?? "Item";
    const quantity = li.quantity ?? 1;
    const unitPriceCents = li.price?.unit_amount ?? 0;
    await db.insert(schema.orderItems).values({
      orderId: order.id,
      productId: meta.productId ?? null,
      sku: meta.sku ?? "",
      name,
      quantity,
      unitPriceCents,
    });
    emailItems.push({ name, quantity, unitPriceCents });

    // Decrement stock. A bundle has no real stock of its own: pull from each
    // component (qty x the bundle quantity). A normal product decrements itself.
    if (meta.productId) {
      const comps = (await db.execute(sql`select component_product_id cid, quantity q from bundle_components where bundle_product_id = ${meta.productId}`)) as unknown as { cid: string; q: number }[];
      if (comps.length) {
        for (const c of comps) {
          await db.update(schema.variants)
            .set({ stock: sql`greatest(${schema.variants.stock} - ${quantity * c.q}, 0)` })
            .where(eq(schema.variants.productId, c.cid));
        }
      } else {
        await db.update(schema.variants)
          .set({ stock: sql`greatest(${schema.variants.stock} - ${quantity}, 0)` })
          .where(eq(schema.variants.productId, meta.productId));
      }
    }
  }
  // Recompute bundle availability from components (covers both bundle purchases and
  // buying a single product that is a component of some bundle).
  await syncBundleStock();

  // Branded order confirmation (no-op if email isn't configured).
  const emailOrder = {
    orderNumber: displayNumber,
    email,
    items: emailItems,
    subtotalCents: session.amount_subtotal ?? 0,
    shippingCents: session.total_details?.amount_shipping ?? 0,
    taxCents: session.total_details?.amount_tax ?? 0,
    totalCents: session.amount_total ?? 0,
    shippingName: ship?.name ?? null,
  };
  await sendOrderConfirmation(emailOrder);

  // Alert the owner(s) that an order came in.
  const adminEmails = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (adminEmails.length) await sendNewOrderAlert(adminEmails, emailOrder);
}
