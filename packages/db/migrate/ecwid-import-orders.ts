/**
 * Import historical Ecwid orders (+ customers) from the latest snapshot into
 * Supabase. Idempotent on orders.ecwid_id. Run after ecwid:import (catalog).
 *
 *   pnpm --filter @wayland/db exec tsx migrate/ecwid-import-orders.ts
 */
import { exportDir as ROOT } from "./env";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { db, schema } from "../src/index";
import { eq } from "drizzle-orm";

const cents = (n: number | undefined | null) => (n == null ? 0 : Math.round(n * 100));

const PAY: Record<string, (typeof schema.paymentStatus.enumValues)[number]> = {
  PAID: "paid",
  AWAITING_PAYMENT: "awaiting_payment",
  CANCELLED: "cancelled",
  REFUNDED: "refunded",
  PARTIALLY_REFUNDED: "partially_refunded",
  INCOMPLETE: "incomplete",
};
const FUL: Record<string, (typeof schema.fulfillmentStatus.enumValues)[number]> = {
  AWAITING_PROCESSING: "awaiting_processing",
  PROCESSING: "processing",
  SHIPPED: "shipped",
  DELIVERED: "delivered",
  WILL_NOT_DELIVER: "will_not_deliver",
  RETURNED: "returned",
};

function parseDate(s?: string): Date {
  if (!s) return new Date(0);
  const iso = s.replace(" ", "T").replace(" +0000", "Z").replace(/ \+0000$/, "Z");
  const d = new Date(iso);
  return isNaN(d.getTime()) ? new Date(0) : d;
}

type Person = {
  name?: string;
  street?: string;
  city?: string;
  stateOrProvinceCode?: string;
  postalCode?: string;
  countryCode?: string;
  phone?: string;
};
function toAddress(p?: Person) {
  if (!p) return undefined;
  return {
    name: p.name,
    street1: p.street,
    city: p.city,
    state: p.stateOrProvinceCode,
    postalCode: p.postalCode,
    country: p.countryCode,
    phone: p.phone,
  };
}

type EcwidOrder = {
  orderNumber: number;
  email?: string;
  paymentStatus?: string;
  fulfillmentStatus?: string;
  subtotal?: number;
  tax?: number;
  total?: number;
  couponDiscount?: number;
  discount?: number;
  refundedAmount?: number;
  createDate?: string;
  shippingPerson?: Person;
  billingPerson?: Person;
  shippingOption?: { shippingMethodName?: string; shippingRate?: number };
  items?: { productId?: number; sku?: string; name?: string; quantity?: number; price?: number }[];
};

async function latestSnapshot(): Promise<string> {
  const dirs = (await readdir(ROOT, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const latest = dirs.at(-1);
  if (!latest) throw new Error(`No snapshot in ${ROOT}`);
  return join(ROOT, latest);
}

async function main() {
  const dir = await latestSnapshot();
  const orders: EcwidOrder[] = JSON.parse(await readFile(join(dir, "orders.json"), "utf8"));
  console.log(`Importing ${orders.length} orders from ${dir}\n`);

  // Map Ecwid product id → our product uuid.
  const products = await db.query.products.findMany({ columns: { id: true, ecwidId: true } });
  const prodByEcwid = new Map(products.filter((p) => p.ecwidId != null).map((p) => [p.ecwidId!, p.id]));

  let imported = 0,
    skipped = 0,
    items = 0;
  for (const o of orders) {
    const email = o.email || `legacy-${o.orderNumber}@wayland.local`;

    const [customer] = await db
      .insert(schema.customers)
      .values({ email, firstName: o.shippingPerson?.name?.split(" ")[0] ?? null })
      .onConflictDoUpdate({ target: schema.customers.email, set: { email } })
      .returning({ id: schema.customers.id });

    const [order] = await db
      .insert(schema.orders)
      .values({
        ecwidId: o.orderNumber,
        orderNumber: o.orderNumber,
        customerId: customer?.id,
        email,
        paymentStatus: PAY[o.paymentStatus ?? ""] ?? "paid",
        fulfillmentStatus: FUL[o.fulfillmentStatus ?? ""] ?? "awaiting_processing",
        subtotalCents: cents(o.subtotal),
        discountCents: cents((o.couponDiscount ?? 0) + (o.discount ?? 0)),
        taxCents: cents(o.tax),
        shippingCents: cents(o.shippingOption?.shippingRate),
        totalCents: cents(o.total),
        refundedCents: cents(o.refundedAmount),
        shippingName: o.shippingPerson?.name ?? null,
        shippingAddress: toAddress(o.shippingPerson),
        billingAddress: toAddress(o.billingPerson),
        shippingMethod: o.shippingOption?.shippingMethodName ?? null,
        createdAt: parseDate(o.createDate),
      })
      .onConflictDoNothing({ target: schema.orders.ecwidId })
      .returning({ id: schema.orders.id });

    if (!order) {
      skipped++;
      continue; // already imported
    }
    imported++;

    for (const it of o.items ?? []) {
      await db.insert(schema.orderItems).values({
        orderId: order.id,
        productId: it.productId != null ? (prodByEcwid.get(it.productId) ?? null) : null,
        sku: it.sku ?? "",
        name: it.name ?? "Item",
        quantity: it.quantity ?? 1,
        unitPriceCents: cents(it.price),
      });
      items++;
    }
    if (imported % 100 === 0) process.stdout.write(`\r  imported ${imported}…`);
  }

  console.log(`\n✓ orders imported: ${imported}, skipped (existing): ${skipped}, line items: ${items}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\nOrder import failed:", e.message);
    process.exit(1);
  });
