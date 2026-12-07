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

/** Receive: each receipt converts a line item's seed into packets on a chosen variant. */
export async function receivePurchaseOrder(
  orderId: string,
  receipts: { itemId: string; variantId: string; packets: number }[],
): Promise<void> {
  await requireAdmin();
  const now = new Date();
  for (const r of receipts) {
    if (!r.variantId || r.packets <= 0) continue;
    await db.execute(sql`update variants set stock = stock + ${r.packets}, updated_at = now() where id = ${r.variantId}`);
    await db.update(schema.purchaseOrderItems)
      .set({ stockedVariantId: r.variantId, packetsAdded: r.packets, receivedAt: now })
      .where(eq(schema.purchaseOrderItems.id, r.itemId));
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

export async function deletePurchaseOrder(orderId: string): Promise<void> {
  await requireAdmin();
  await db.delete(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, orderId));
  revalidatePath("/admin/purchase-orders");
  revalidatePath("/admin/sourcing");
}
