import type Stripe from "stripe";
import { db, eq, schema, sql } from "@wayland/db";
import { getStripe } from "@/lib/stripe";
import { sendOrderConfirmation } from "@/lib/email";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const sig = req.headers.get("stripe-signature");
  if (!secret || !sig) return new Response("webhook not configured", { status: 503 });

  const stripe = getStripe();
  const body = await req.text();

  let event: Stripe.Event;
  try {
    // Async variant — required in edge/worker crypto; works in Node too.
    event = await stripe.webhooks.constructEventAsync(body, sig, secret);
  } catch (err) {
    return new Response(`Invalid signature: ${(err as Error).message}`, { status: 400 });
  }

  // `completed` ≠ paid — guard on payment_status.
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

  return new Response("ok");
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
    expand: ["line_items.data.price.product"],
  });

  const next = await db.execute(
    sql`select coalesce(max(order_number), 1000)::int + 1 as next from orders`,
  );
  const orderNumber = Number((next as unknown as { next: number }[])[0]?.next ?? 1001);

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

  // Shipping address (API has shifted this field across versions — read defensively).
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
    })
    .returning({ id: schema.orders.id });

  if (!order) throw new Error("order insert failed");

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

    // Decrement stock on the product's variant(s).
    if (meta.productId) {
      await db
        .update(schema.variants)
        .set({ stock: sql`greatest(${schema.variants.stock} - ${li.quantity ?? 1}, 0)` })
        .where(eq(schema.variants.productId, meta.productId));
    }
  }

  // Branded order confirmation (no-op if email isn't configured).
  await sendOrderConfirmation({
    orderNumber,
    email,
    items: emailItems,
    subtotalCents: session.amount_subtotal ?? 0,
    shippingCents: session.total_details?.amount_shipping ?? 0,
    taxCents: session.total_details?.amount_tax ?? 0,
    totalCents: session.amount_total ?? 0,
    shippingName: ship?.name ?? null,
  });
}
