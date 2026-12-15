import { db, sql } from "@wayland/db";

/**
 * Purchase orders: seed we have bought from a vendor, tracked from "on order"
 * through "received" (when the bulk seed becomes packet stock). Feeds the admin
 * Purchase Orders page and, via on-order product ids, suppresses buy-plan
 * suggestions for varieties already on the way.
 */

export type POVariantOption = { id: string; name: string; seedCount: number | null; stock: number };

export type POItem = {
  id: string;
  productId: string | null;
  productName: string | null;
  offeringId: string | null;
  description: string;
  packLabel: string | null;
  quantity: number;
  seedCount: number | null;
  unitPriceCents: number;
  scheduleFCategory: string | null;
  stockedVariantId: string | null;
  packetsAdded: number | null;
  receivedAt: string | null;
  variants: POVariantOption[];
};

export type PurchaseOrder = {
  id: string;
  vendorId: string | null;
  vendorName: string;
  status: "draft" | "on_order" | "received" | "cancelled";
  reference: string | null;
  placedAt: string;
  receivedAt: string | null;
  totalCents: number;
  shippingCents: number;
  taxCents: number;
  source: string;
  emailFrom: string | null;
  notes: string | null;
  trackingNumber: string | null;
  items: POItem[];
};

export async function getPurchaseOrders(): Promise<PurchaseOrder[]> {
  const orders = (await db.execute(sql`
    select id, vendor_id, vendor_name, status, reference, placed_at, received_at, total_cents,
      shipping_cents, tax_cents, source, email_from, notes, tracking_number
    from purchase_orders order by placed_at desc, created_at desc`)) as unknown as {
    id: string; vendor_id: string | null; vendor_name: string; status: PurchaseOrder["status"];
    reference: string | null; placed_at: string; received_at: string | null; total_cents: number;
    shipping_cents: number; tax_cents: number; source: string; email_from: string | null; notes: string | null; tracking_number: string | null;
  }[];
  if (orders.length === 0) return [];

  const items = (await db.execute(sql`
    select i.id, i.purchase_order_id, i.product_id, p.name product_name, i.offering_id, i.description,
      i.pack_label, i.quantity, i.seed_count, i.unit_price_cents, i.schedule_f_category, i.stocked_variant_id, i.packets_added, i.received_at
    from purchase_order_items i left join products p on p.id = i.product_id
    order by i.created_at`)) as unknown as {
    id: string; purchase_order_id: string; product_id: string | null; product_name: string | null;
    offering_id: string | null; description: string; pack_label: string | null; quantity: number;
    seed_count: number | null; unit_price_cents: number; schedule_f_category: string | null; stocked_variant_id: string | null;
    packets_added: number | null; received_at: string | null;
  }[];

  // Variant choices for every product referenced, so receiving can target a packet SKU.
  const productIds = [...new Set(items.map((i) => i.product_id).filter(Boolean))] as string[];
  const variantsByProduct = new Map<string, POVariantOption[]>();
  if (productIds.length > 0) {
    const vrows = (await db.execute(sql`
      select id, product_id, name, seed_count, stock from variants
      where product_id in (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})
      order by position, name`)) as unknown as {
      id: string; product_id: string; name: string; seed_count: number | null; stock: number;
    }[];
    for (const v of vrows) {
      const arr = variantsByProduct.get(v.product_id) ?? [];
      arr.push({ id: v.id, name: v.name, seedCount: v.seed_count, stock: v.stock });
      variantsByProduct.set(v.product_id, arr);
    }
  }

  const itemsByOrder = new Map<string, POItem[]>();
  for (const i of items) {
    const arr = itemsByOrder.get(i.purchase_order_id) ?? [];
    arr.push({
      id: i.id, productId: i.product_id, productName: i.product_name, offeringId: i.offering_id,
      description: i.description, packLabel: i.pack_label, quantity: i.quantity, seedCount: i.seed_count,
      unitPriceCents: i.unit_price_cents, scheduleFCategory: i.schedule_f_category,
      stockedVariantId: i.stocked_variant_id, packetsAdded: i.packets_added,
      receivedAt: i.received_at, variants: (i.product_id && variantsByProduct.get(i.product_id)) || [],
    });
    itemsByOrder.set(i.purchase_order_id, arr);
  }

  return orders.map((o) => ({
    id: o.id, vendorId: o.vendor_id, vendorName: o.vendor_name, status: o.status, reference: o.reference,
    placedAt: o.placed_at, receivedAt: o.received_at, totalCents: o.total_cents,
    shippingCents: o.shipping_cents, taxCents: o.tax_cents, source: o.source, emailFrom: o.email_from, notes: o.notes,
    trackingNumber: o.tracking_number,
    items: itemsByOrder.get(o.id) ?? [],
  }));
}

/** Product ids with seed currently on order (not yet received). Used to suppress buy-plan noise. */
export async function getOnOrderProductIds(): Promise<Set<string>> {
  const rows = (await db.execute(sql`
    select distinct i.product_id from purchase_order_items i
    join purchase_orders o on o.id = i.purchase_order_id
    where o.status = 'on_order' and i.product_id is not null and i.received_at is null`)) as unknown as { product_id: string }[];
  return new Set(rows.map((r) => r.product_id));
}
