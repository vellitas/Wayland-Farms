import "../migrate/env";
import { db, sql, schema, eq } from "../src/index";

/**
 * One-off: record two real orders the owner placed (Dec 2026) and set the Aji
 * Amarillo packet to 10 seeds. Idempotent by (vendorName + totalCents).
 *
 *   pnpm --filter @wayland/db exec tsx scripts/seed-purchase-orders-dec2026.ts
 */

const PLACED = new Date("2026-12-07T12:00:00Z");
const TRUE_LEAF = "4302ade6-21d2-4401-bd54-598c619f9937";

const ORDERS = [
  {
    vendorId: TRUE_LEAF,
    vendorName: "True Leaf Market",
    items: [
      { productId: "6268e81e-f23b-4d0a-8f67-16d95611eb88", offeringId: null, description: "Shishito · 0.25 oz", packLabel: "0.25 oz", quantity: 1, seedCount: 3500, unitPriceCents: 1544 },
      { productId: "0ee095c5-739e-474a-b178-2bf627de93dc", offeringId: "38647f7a-4af7-480a-bce0-7cc6ab5d7c76", description: "Fish Ornamental (Organic) · 0.25 oz", packLabel: "0.25 oz", quantity: 1, seedCount: 1200, unitPriceCents: 3123 },
      { productId: "87927f47-4574-4a4b-aa51-5d2e93f04ef8", offeringId: "286aa10a-c597-443c-b274-d14cc12273d1", description: "Santa Fe Grande · 1 oz", packLabel: "1 oz", quantity: 2, seedCount: 4000, unitPriceCents: 1361 },
    ],
    notes: "Shishito 0.25 oz seed count is an estimate (~3,500); confirm on the packet.",
  },
  {
    vendorId: null,
    vendorName: "Neera Seeds",
    items: [
      { productId: "eec1b874-59b8-43b7-9658-00f874c3f994", offeringId: null, description: "Aji Amarillo Seeds for Planting (Heirloom, Organic) · 1000 pcs", packLabel: "1000 pcs", quantity: 1, seedCount: 1000, unitPriceCents: 8999 },
    ],
    notes: "Ordered from neeraseeds.com.",
  },
] as const;

async function main() {
  // Aji Amarillo -> 10 seeds per packet.
  const aji = await db.update(schema.variants)
    .set({ seedCount: 10, updatedAt: new Date() })
    .where(eq(schema.variants.productId, "eec1b874-59b8-43b7-9658-00f874c3f994"))
    .returning({ id: schema.variants.id });
  console.log(`Aji Amarillo: set ${aji.length} variant(s) to 10 seeds/packet.`);

  for (const o of ORDERS) {
    const total = o.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
    const existing = (await db.execute(sql`select id from purchase_orders where vendor_name = ${o.vendorName} and total_cents = ${total} limit 1`)) as unknown as { id: string }[];
    if (existing.length) { console.log(`Skip ${o.vendorName} ${(total / 100).toFixed(2)} (already recorded).`); continue; }

    const [po] = await db.insert(schema.purchaseOrders).values({
      vendorId: o.vendorId, vendorName: o.vendorName, status: "on_order",
      placedAt: PLACED, totalCents: total, notes: o.notes,
    }).returning({ id: schema.purchaseOrders.id });

    await db.insert(schema.purchaseOrderItems).values(o.items.map((i) => ({
      purchaseOrderId: po!.id, productId: i.productId, offeringId: i.offeringId,
      description: i.description, packLabel: i.packLabel, quantity: i.quantity,
      seedCount: i.seedCount, unitPriceCents: i.unitPriceCents,
    })));
    console.log(`Recorded ${o.vendorName}: ${o.items.length} item(s), $${(total / 100).toFixed(2)}.`);
  }
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
