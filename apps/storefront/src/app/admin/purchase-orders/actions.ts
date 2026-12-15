"use server";

import { revalidatePath } from "next/cache";
import { db, eq, sql, schema } from "@wayland/db";
import { createClient, isAllowedAdmin } from "@/lib/supabase/server";

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedAdmin(user.email)) throw new Error("Unauthorized");
}

export type POItemInput = {
  productId: string | null;
  offeringId?: string | null;
  description: string;
  packLabel?: string | null;
  quantity: number;
  seedCount?: number | null;
  unitPriceCents: number;
};

export type POInput = {
  vendorId: string | null;
  vendorName: string;
  reference?: string | null;
  placedAt?: string | null; // yyyy-mm-dd
  notes?: string | null;
  items: POItemInput[];
};

export async function createPurchaseOrder(input: POInput): Promise<{ id: string }> {
  await requireAdmin();
  const vendorName = input.vendorName.trim();
  if (!vendorName) throw new Error("Vendor is required");
  const items = input.items.filter((i) => i.description.trim() && i.quantity > 0);
  if (items.length === 0) throw new Error("Add at least one line item");

  const totalCents = items.reduce((s, i) => s + Math.max(1, i.quantity) * Math.max(0, i.unitPriceCents), 0);
  const [po] = await db.insert(schema.purchaseOrders).values({
    vendorId: input.vendorId,
    vendorName,
    reference: input.reference?.trim() || null,
    placedAt: input.placedAt ? new Date(input.placedAt + "T12:00:00Z") : undefined,
    notes: input.notes?.trim() || null,
    totalCents,
  }).returning({ id: schema.purchaseOrders.id });

  await db.insert(schema.purchaseOrderItems).values(items.map((i) => ({
    purchaseOrderId: po!.id,
    productId: i.productId,
    offeringId: i.offeringId ?? null,
    description: i.description.trim(),
    packLabel: i.packLabel?.trim() || null,
    quantity: Math.max(1, i.quantity),
    seedCount: i.seedCount ?? null,
    unitPriceCents: Math.max(0, i.unitPriceCents),
  })));

  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/sourcing");
  return { id: po!.id };
}

/**
 * Receive: each receipt converts a line item's seed into packets on a chosen variant,
 * and records the seed lot (germination %, test date, lot, supplier SKU) for labels and
 * traceability. Lot fields are optional, but germ % and test date belong on the packet
 * label, so receiving is the point of capture.
 */
export type Receipt = {
  itemId: string;
  variantId: string;
  packets: number;
  seedsPerPacket?: number | null;
  germPct?: number | null;
  germDate?: string | null; // yyyy-mm-dd
  lot?: string | null;
  vendorSku?: string | null;
};

export async function receivePurchaseOrder(orderId: string, receipts: Receipt[]): Promise<void> {
  await requireAdmin();
  const now = new Date();
  const poRows = (await db.execute(sql`select vendor_name from purchase_orders where id = ${orderId} limit 1`)) as unknown as { vendor_name: string }[];
  const supplier = poRows[0]?.vendor_name ?? null;
  for (const r of receipts) {
    if (!r.variantId || r.packets <= 0) continue;
    // Keep the packet size in sync with how it was actually repacked, when provided.
    await db.execute(sql`update variants set stock = stock + ${r.packets}, seed_count = coalesce(${r.seedsPerPacket ?? null}, seed_count), updated_at = now() where id = ${r.variantId}`);
    await db.update(schema.purchaseOrderItems)
      .set({ stockedVariantId: r.variantId, packetsAdded: r.packets, receivedAt: now })
      .where(eq(schema.purchaseOrderItems.id, r.itemId));
    // One seed_lot per received line; replace any prior lot for this line on re-receive.
    await db.execute(sql`delete from seed_lots where purchase_order_item_id = ${r.itemId}`);
    await db.execute(sql`
      insert into seed_lots (variant_id, product_id, purchase_order_item_id, supplier, vendor_sku, lot_code, germination_pct, germ_test_date, seeds_per_packet, packets_added)
      select ${r.variantId}, i.product_id, ${r.itemId}, ${supplier}, ${r.vendorSku || null}, ${r.lot || null}, ${r.germPct ?? null}, ${r.germDate || null}, ${r.seedsPerPacket ?? null}, ${r.packets}
      from purchase_order_items i where i.id = ${r.itemId}`);
  }
  await db.update(schema.purchaseOrders)
    .set({ status: "received", receivedAt: now, updatedAt: now })
    .where(eq(schema.purchaseOrders.id, orderId));

  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/sourcing");
  revalidatePath("/admin/products");
}

export async function setPurchaseOrderStatus(orderId: string, status: "on_order" | "cancelled"): Promise<void> {
  await requireAdmin();
  await db.update(schema.purchaseOrders)
    .set({ status, receivedAt: null, updatedAt: new Date() })
    .where(eq(schema.purchaseOrders.id, orderId));
  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/sourcing");
}

/** Record (or clear) the vendor's inbound tracking number(s) on a purchase order. */
export async function setPurchaseOrderTracking(orderId: string, tracking: string): Promise<void> {
  await requireAdmin();
  const value = tracking.trim();
  await db.execute(sql`update purchase_orders set tracking_number=${value || null}, updated_at=now() where id=${orderId}`);
  revalidatePath("/admin/purchase-orders");
}

export async function deletePurchaseOrder(orderId: string): Promise<void> {
  await requireAdmin();
  await db.delete(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, orderId));
  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/sourcing");
}

// ---- receipt-draft review --------------------------------------------------

type PoItemPatch = {
  scheduleFCategory?: typeof schema.scheduleFCategory.enumValues[number];
  productId?: string | null;
  quantity?: number;
  unitPriceCents?: number;
  description?: string;
};

export async function updatePoItem(itemId: string, patch: PoItemPatch): Promise<void> {
  await requireAdmin();
  const set: Record<string, unknown> = {};
  if (patch.scheduleFCategory !== undefined) set.scheduleFCategory = patch.scheduleFCategory;
  if (patch.productId !== undefined) set.productId = patch.productId || null;
  if (patch.quantity !== undefined) set.quantity = Math.max(1, patch.quantity);
  if (patch.unitPriceCents !== undefined) set.unitPriceCents = Math.max(0, Math.round(patch.unitPriceCents));
  if (patch.description !== undefined) set.description = patch.description.trim();
  if (Object.keys(set).length === 0) return;
  await db.update(schema.purchaseOrderItems).set(set).where(eq(schema.purchaseOrderItems.id, itemId));
  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/taxes");
}

export async function updateDraftOrder(orderId: string, patch: { vendorName?: string; reference?: string | null; placedAt?: string | null; shippingCents?: number; taxCents?: number }): Promise<void> {
  await requireAdmin();
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.vendorName !== undefined && patch.vendorName.trim()) set.vendorName = patch.vendorName.trim();
  if (patch.reference !== undefined) set.reference = patch.reference?.trim() || null;
  if (patch.placedAt !== undefined) set.placedAt = patch.placedAt ? new Date(patch.placedAt + "T12:00:00Z") : null;
  if (patch.shippingCents !== undefined) set.shippingCents = Math.max(0, Math.round(patch.shippingCents));
  if (patch.taxCents !== undefined) set.taxCents = Math.max(0, Math.round(patch.taxCents));
  await db.update(schema.purchaseOrders).set(set).where(eq(schema.purchaseOrders.id, orderId));
  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/taxes");
}

/** Approve a parsed draft: recompute its subtotal from the (possibly edited) items
 *  and move it out of draft. "on_order" for seed still to receive into stock,
 *  "received" for expenses / things already in hand. */
export async function approveDraft(orderId: string, status: "on_order" | "received"): Promise<void> {
  await requireAdmin();
  const rows = (await db.execute(sql`select coalesce(sum(quantity * unit_price_cents), 0)::int subtotal from purchase_order_items where purchase_order_id = ${orderId}`)) as unknown as { subtotal: number }[];
  await db.update(schema.purchaseOrders)
    .set({ status, totalCents: rows[0]?.subtotal ?? 0, receivedAt: status === "received" ? new Date() : null, updatedAt: new Date() })
    .where(eq(schema.purchaseOrders.id, orderId));
  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/sourcing");
  revalidatePath("/admin/taxes");
}
