import { NextResponse } from "next/server";
import { db, inArray, schema } from "@wayland/db";
import { getLiveRates } from "@/lib/easypost";
import { composeShippingOptions, toParcelOunces } from "@/lib/shipping";

export const runtime = "nodejs";

type Incoming = { items?: { productId: string; qty: number }[]; toZip?: string };

export async function POST(req: Request) {
  const { items, toZip }: Incoming = await req.json().catch(() => ({}));
  if (!items?.length || !toZip || !/^\d{5}$/.test(toZip)) {
    return NextResponse.json({ rates: [], live: false });
  }

  const rows = await db.query.products.findMany({
    where: inArray(
      schema.products.id,
      items.map((i) => i.productId),
    ),
    columns: { id: true, priceFromCents: true },
    with: { variants: { columns: { priceCents: true, weightGrams: true } } },
  });

  let subtotalCents = 0;
  let totalGrams = 0;
  for (const it of items) {
    const p = rows.find((r) => r.id === it.productId);
    if (!p) continue;
    const qty = Math.max(1, Math.min(99, Math.floor(Number(it.qty) || 1)));
    subtotalCents += (p.priceFromCents ?? p.variants?.[0]?.priceCents ?? 0) * qty;
    totalGrams += (p.variants?.[0]?.weightGrams ?? 28) * qty;
  }

  const live = await getLiveRates(toZip, toParcelOunces(totalGrams));
  const tiers = composeShippingOptions(subtotalCents, totalGrams, live);

  return NextResponse.json({
    live: live.length > 0,
    rates: tiers.map((t) => ({ label: t.label, amountCents: t.amountCents })),
  });
}
