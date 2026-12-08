import "../migrate/env";
import { db, sql, schema } from "../src/index";

/**
 * One-off: record the Osborne order (confirmation #8GAKEET5N). Idempotent by reference.
 *   pnpm --filter @wayland/db exec tsx scripts/seed-po-osborne-8gakeet5n.ts
 */

const REFERENCE = "8GAKEET5N";
const OSBORNE = "907a3a35-5801-4e68-91e4-90a0489534a9";
const PLACED = new Date("2026-12-07T12:00:00Z");

const ITEMS = [
  { productId: "80dffbbc-f007-4bed-8cb3-b09510cd61dd", offeringId: "12ff7503-57e5-4a86-b8b5-a5704a5caea7", description: "Toronjina F1 Organic Tomato · 100SD", packLabel: "100SD", quantity: 1, seedCount: 100, unitPriceCents: 4330 },
  { productId: "8a778ef7-c210-439b-9240-a69aeede72fa", offeringId: "f7f869a1-e518-4438-bc39-e90de1f92b7d", description: "Natural Bright XR F1 Organic Corn · 1M (1,000 seeds)", packLabel: "1M", quantity: 1, seedCount: 1000, unitPriceCents: 3450 },
];

async function main() {
  const total = ITEMS.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0); // 7780
  const existing = (await db.execute(sql`select id from purchase_orders where reference = ${REFERENCE} limit 1`)) as unknown as { id: string }[];
  if (existing.length) { console.log(`Skip: Osborne #${REFERENCE} already recorded.`); process.exit(0); }

  const [po] = await db.insert(schema.purchaseOrders).values({
    vendorId: OSBORNE, vendorName: "Osborne Seed", status: "on_order", reference: REFERENCE,
    placedAt: PLACED, totalCents: total,
    notes: "Shipping $15.00; order total $92.80.",
  }).returning({ id: schema.purchaseOrders.id });

  await db.insert(schema.purchaseOrderItems).values(ITEMS.map((i) => ({
    purchaseOrderId: po!.id, productId: i.productId, offeringId: i.offeringId,
    description: i.description, packLabel: i.packLabel, quantity: i.quantity,
    seedCount: i.seedCount, unitPriceCents: i.unitPriceCents,
  })));
  console.log(`Recorded Osborne #${REFERENCE}: ${ITEMS.length} items, line total $${(total / 100).toFixed(2)} (+$15 shipping = $92.80).`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
