"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, eq, inArray, schema } from "@wayland/db";
import { createClient, isAllowedAdmin } from "@/lib/supabase/server";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isAllowedAdmin(user.email)) throw new Error("Unauthorized");
}

export async function setProductEnabled(productId: string, enabled: boolean) {
  await requireAdmin();
  await db.update(schema.products).set({ enabled }).where(eq(schema.products.id, productId));
  revalidatePath("/admin/products");
}

export async function bulkSetEnabled(productIds: string[], enabled: boolean) {
  await requireAdmin();
  if (productIds.length === 0) return;
  await db.update(schema.products).set({ enabled }).where(inArray(schema.products.id, productIds));
  revalidatePath("/admin/products");
}

export async function setProductSupplier(productId: string, supplier: string) {
  await requireAdmin();
  await db.update(schema.products).set({ supplier }).where(eq(schema.products.id, productId));
  revalidatePath("/admin/products");
}

export async function bulkSetSupplier(productIds: string[], supplier: string) {
  await requireAdmin();
  if (productIds.length === 0) return;
  await db.update(schema.products).set({ supplier }).where(inArray(schema.products.id, productIds));
  revalidatePath("/admin/products");
}

type FulfillmentStatus = (typeof schema.fulfillmentStatus.enumValues)[number];
type PaymentStatus = (typeof schema.paymentStatus.enumValues)[number];

export async function updateOrder(
  orderId: string,
  data: {
    fulfillmentStatus: string;
    paymentStatus: string;
    trackingNumber: string;
    shippingMethod: string;
    staffNote: string;
  },
) {
  await requireAdmin();
  await db
    .update(schema.orders)
    .set({
      fulfillmentStatus: data.fulfillmentStatus as FulfillmentStatus,
      paymentStatus: data.paymentStatus as PaymentStatus,
      trackingNumber: data.trackingNumber.trim() || null,
      shippingMethod: data.shippingMethod.trim() || null,
      staffNote: data.staffNote.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId));
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}
