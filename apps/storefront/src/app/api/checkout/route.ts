import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { db, inArray, schema } from "@wayland/db";
import { getStripe, stripeConfigured } from "@/lib/stripe";
import { shippingTiersFor } from "@/lib/shipping";

export const runtime = "nodejs";

type Incoming = { items?: { productId: string; qty: number }[] };

export async function POST(req: Request) {
  if (!stripeConfigured()) {
    return NextResponse.json({ error: "Checkout is not configured yet." }, { status: 503 });
  }

  const { items }: Incoming = await req.json().catch(() => ({}));
  if (!items?.length) {
    return NextResponse.json({ error: "Your cart is empty." }, { status: 400 });
  }

  // SECURITY: never trust client prices. Re-read authoritative data from the DB.
  const ids = items.map((i) => i.productId);
  const rows = await db.query.products.findMany({
    where: inArray(schema.products.id, ids),
    with: {
      images: { columns: { url: true, position: true } },
      variants: { columns: { priceCents: true, stock: true } },
    },
  });

  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
  let subtotalCents = 0;
  for (const it of items) {
    const p = rows.find((r) => r.id === it.productId);
    if (!p || !p.enabled) continue;
    const unit = p.priceFromCents ?? p.variants?.[0]?.priceCents ?? 0;
    if (unit <= 0) continue;
    const qty = Math.max(1, Math.min(99, Math.floor(Number(it.qty) || 1)));
    subtotalCents += unit * qty;
    const image = p.images?.slice().sort((a, b) => a.position - b.position)[0]?.url;
    lineItems.push({
      quantity: qty,
      price_data: {
        currency: "usd",
        unit_amount: unit,
        product_data: {
          name: p.name,
          images: image ? [image] : undefined,
          metadata: { productId: p.id, sku: p.sku },
        },
      },
    });
  }

  if (!lineItems.length) {
    return NextResponse.json({ error: "No purchasable items in cart." }, { status: 400 });
  }

  const origin = req.headers.get("origin") ?? new URL(req.url).origin;
  const stripe = getStripe();

  const session = await stripe.checkout.sessions.create({
    ui_mode: "embedded_page",
    mode: "payment",
    line_items: lineItems,
    // Enable once Stripe Tax is activated + nexus registered in the dashboard.
    automatic_tax: { enabled: false },
    shipping_address_collection: { allowed_countries: ["US"] },
    // Value-based options: cheap untracked for light orders, tracked always;
    // high-value orders are tracked-only (proof of delivery).
    shipping_options: shippingTiersFor(subtotalCents).map((t) => ({
      shipping_rate_data: {
        type: "fixed_amount",
        display_name: t.label,
        fixed_amount: { amount: t.amountCents, currency: "usd" },
        delivery_estimate: {
          minimum: { unit: "business_day", value: t.minDays },
          maximum: { unit: "business_day", value: t.maxDays },
        },
      },
    })),
    return_url: `${origin}/checkout/return?session_id={CHECKOUT_SESSION_ID}`,
  });

  return NextResponse.json({ clientSecret: session.client_secret });
}
