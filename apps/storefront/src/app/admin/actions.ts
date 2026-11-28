"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, eq, inArray, schema, sql } from "@wayland/db";
import { createClient, isAllowedAdmin } from "@/lib/supabase/server";
import { buyLabel } from "@/lib/easypost";
import { toParcelOunces } from "@/lib/shipping";
import { sendShippingNotification } from "@/lib/email";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isAllowedAdmin(user.email)) throw new Error("Unauthorized");
}

/** Load an order and send the branded "shipped" email. */
async function emailShipped(orderId: string) {
  const o = await db.query.orders.findFirst({
    where: eq(schema.orders.id, orderId),
    with: { items: true },
  });
  if (!o) return;
  await sendShippingNotification({
    orderNumber: o.orderNumber,
    email: o.email,
    items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPriceCents: i.unitPriceCents })),
    subtotalCents: o.subtotalCents,
    shippingCents: o.shippingCents,
    taxCents: o.taxCents,
    totalCents: o.totalCents,
    shippingName: o.shippingName,
    trackingNumber: o.trackingNumber,
    shippingMethod: o.shippingMethod,
  });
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
  const prev = await db.query.orders.findFirst({
    where: eq(schema.orders.id, orderId),
    columns: { fulfillmentStatus: true },
  });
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

  // Notify the customer when the order first transitions to "shipped".
  if (prev?.fulfillmentStatus !== "shipped" && data.fulfillmentStatus === "shipped") {
    await emailShipped(orderId);
  }
}

export async function buyOrderLabel(
  orderId: string,
): Promise<{ ok: boolean; error?: string; labelUrl?: string; tracking?: string }> {
  await requireAdmin();
  const order = await db.query.orders.findFirst({ where: eq(schema.orders.id, orderId) });
  if (!order) return { ok: false, error: "Order not found." };

  const addr = order.shippingAddress;
  const w = await db.execute(sql`
    select coalesce(sum(it.quantity * coalesce(v.weight_grams, 2)), 0)::int grams
    from order_items it
    left join lateral (select weight_grams from variants v where v.product_id = it.product_id limit 1) v on true
    where it.order_id = ${orderId}`);
  const grams = Number((w as unknown as { grams: number }[])[0]?.grams ?? 0) || 56;

  const result = await buyLabel(
    {
      name: order.shippingName ?? addr?.name,
      street1: addr?.street1,
      street2: addr?.street2,
      city: addr?.city,
      state: addr?.state,
      zip: addr?.postalCode,
      phone: addr?.phone,
      email: order.email,
    },
    toParcelOunces(grams),
  );
  if ("error" in result) return { ok: false, error: result.error };

  await db
    .update(schema.orders)
    .set({
      trackingNumber: result.trackingCode,
      shippingLabelUrl: result.labelUrl,
      shippingMethod: `${result.carrier} ${result.service}`,
      fulfillmentStatus: "shipped",
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId));
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  await emailShipped(orderId); // label bought → order is shipped
  return { ok: true, labelUrl: result.labelUrl, tracking: result.trackingCode };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}
