import "server-only";
import { db, sql, schema } from "@wayland/db";
import { amazonConfigured, listOrders, getOrderItems, type AmazonOrderSummary } from "./amazon";

/**
 * Pull Amazon orders into our orders table using only non-PII data (order number,
 * items, totals, status). No buyer name/address is fetched or stored. Orders are
 * keyed by the Amazon order number (orders.external_id), so re-running is safe.
 */

type FulfillmentStatus = typeof schema.fulfillmentStatus.enumValues[number];

// Amazon OrderStatus -> our fulfillment status.
function mapStatus(s: string): FulfillmentStatus {
  switch (s) {
    case "Shipped": return "shipped";
    case "Canceled": return "will_not_deliver";
    default: return "awaiting_processing"; // Pending, Unshipped, PartiallyShipped, etc.
  }
}
const toCents = (amt?: string) => Math.round((parseFloat(amt ?? "0") || 0) * 100);

export type SyncResult = { imported: number; skipped: number; unmatchedSkus: string[] };

export async function syncAmazonOrders(sinceIso?: string): Promise<SyncResult> {
  if (!amazonConfigured()) throw new Error("Amazon SP-API is not configured.");
  const since = sinceIso ?? new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

  const summaries = await listOrders(since);
  if (summaries.length === 0) return { imported: 0, skipped: 0, unmatchedSkus: [] };

  // Which of these are already imported?
  const ids = summaries.map((o) => o.AmazonOrderId);
  const existingRows = (await db.execute(sql`select external_id from orders where external_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)) as unknown as { external_id: string }[];
  const existing = new Set(existingRows.map((r) => r.external_id));

  // SKU -> our variant/product, for naming + soft links on the line items.
  const vrows = (await db.execute(sql`select v.id, v.sku, v.name variant_name, v.product_id, p.name product_name from variants v join products p on p.id = v.product_id`)) as unknown as { id: string; sku: string; variant_name: string; product_id: string; product_name: string }[];
  const bySku = new Map(vrows.map((v) => [v.sku, v]));

  let nextNum = Number(((await db.execute(sql`select coalesce(max(order_number), 1000)::int + 1 as next from orders`)) as unknown as { next: number }[])[0]?.next ?? 1001);

  let imported = 0, skipped = 0;
  const unmatched = new Set<string>();

  for (const o of summaries as AmazonOrderSummary[]) {
    if (existing.has(o.AmazonOrderId)) { skipped++; continue; }
    const items = await getOrderItems(o.AmazonOrderId);
    const currency = (o.OrderTotal?.CurrencyCode ?? "USD").toLowerCase();
    const subtotal = items.reduce((s, it) => s + toCents(it.ItemPrice?.Amount), 0);
    const createdAt = o.PurchaseDate ? new Date(o.PurchaseDate) : new Date();

    const [order] = await db.insert(schema.orders).values({
      orderNumber: nextNum++,
      displayNumber: o.AmazonOrderId, // show the Amazon order number, per the owner's request
      channel: "amazon",
      externalId: o.AmazonOrderId,
      email: `amazon-${o.AmazonOrderId}@marketplace.invalid`, // synthetic; Amazon never gives a real email
      paymentStatus: "paid",
      fulfillmentStatus: mapStatus(o.OrderStatus),
      subtotalCents: subtotal,
      totalCents: toCents(o.OrderTotal?.Amount) || subtotal,
      currency,
      shippingMethod: o.ShipServiceLevel ?? null,
      staffNote: `Amazon ${o.FulfillmentChannel ?? "order"} · ${o.MarketplaceId ?? ""}`.trim(),
      createdAt,
    }).returning({ id: schema.orders.id });

    for (const it of items) {
      const sku = it.SellerSKU ?? it.ASIN ?? "UNKNOWN";
      const match = it.SellerSKU ? bySku.get(it.SellerSKU) : undefined;
      if (it.SellerSKU && !match) unmatched.add(it.SellerSKU);
      const qty = it.QuantityOrdered && it.QuantityOrdered > 0 ? it.QuantityOrdered : 1;
      await db.insert(schema.orderItems).values({
        orderId: order!.id,
        productId: match?.product_id ?? null,
        variantId: match?.id ?? null,
        sku,
        name: it.Title ?? match?.product_name ?? sku,
        variantName: match?.variant_name ?? null,
        quantity: qty,
        unitPriceCents: Math.round(toCents(it.ItemPrice?.Amount) / qty), // ItemPrice is the line total
      });
    }
    imported++;
  }

  return { imported, skipped, unmatchedSkus: [...unmatched] };
}
