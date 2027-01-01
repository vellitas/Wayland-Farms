"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, and, asc, eq, inArray, isNull, schema, sql } from "@wayland/db";
import { createClient, isAllowedAdmin } from "@/lib/supabase/server";
import { logAudit } from "@/lib/audit";
import { listServices, buyLabelForService, refundLabel, type ServiceRate, type ToAddress } from "@/lib/easypost";
import { toParcelOunces } from "@/lib/shipping";
import { sendBackInStock, sendShippingNotification } from "@/lib/email";
import { SITE_URL } from "@/lib/site";
import { runImport, type ImportResult } from "@/lib/ai-import";
import { rehostImage, putImage, contentType } from "@/lib/storage";
import { createDiscount, setDiscountActive, type CreateDiscountInput } from "@/lib/discounts";
import { generateSeoFor } from "@/lib/seo";
import { generateEnrichment, type Enrichment } from "@/lib/enrich";
import { generateJournalPost, type GeneratedPost } from "@/lib/journal-ai";
import { generateVarietyGuide, type GeneratedGuide } from "@/lib/variety-guide-ai";
import { getProductBySlug } from "@/lib/catalog";
import { HEAT_LEVELS } from "@/lib/types";
import { parsePack } from "@/lib/sourcing-math";
import { extractOfferings } from "@/lib/sourcing-import";
import { orderDisplay } from "@/lib/order-number";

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
    orderNumber: orderDisplay(o),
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
    staffNote: string;
  },
) {
  await requireAdmin();
  await logAudit("update_order", { target: orderId });
  const prev = await db.query.orders.findFirst({
    where: eq(schema.orders.id, orderId),
    columns: { fulfillmentStatus: true },
  });
  // Tracking + shipping method are owned by the Shipping panel (saveShipment), so this
  // only touches status, payment, and the staff note, no duplicate tracking fields.
  await db
    .update(schema.orders)
    .set({
      fulfillmentStatus: data.fulfillmentStatus as FulfillmentStatus,
      paymentStatus: data.paymentStatus as PaymentStatus,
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

/**
 * Record a shipment entered by hand (an order shipped outside our label flow, e.g. an
 * Amazon order, or a correction). Single home for tracking + method so the UI doesn't
 * duplicate them. Marks the order shipped (and emails the customer) on first ship.
 */
export async function saveShipment(
  orderId: string,
  data: { trackingNumber: string; shippingMethod: string; markShipped: boolean },
): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  await logAudit("save_shipment", { target: orderId });
  const prev = await db.query.orders.findFirst({
    where: eq(schema.orders.id, orderId),
    columns: { fulfillmentStatus: true },
  });
  const shipped = data.markShipped || prev?.fulfillmentStatus === "shipped";
  await db
    .update(schema.orders)
    .set({
      trackingNumber: data.trackingNumber.trim() || null,
      shippingMethod: data.shippingMethod.trim() || null,
      ...(data.markShipped ? { fulfillmentStatus: "shipped" as FulfillmentStatus } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId));
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  if (data.markShipped && prev?.fulfillmentStatus !== "shipped") {
    try { await emailShipped(orderId); } catch { /* notification is best-effort */ }
  }
  void shipped;
  return { ok: true };
}

/** Move packets from local stock to Amazon FBA (a physical shipment to Amazon).
 *  Reduces local stock and raises Amazon stock by the amount actually available. */
export async function transferToAmazonFba(variantId: string, qty: number): Promise<{ ok: boolean; stock?: number; amazonStock?: number; error?: string }> {
  await requireAdmin();
  const n = Math.max(1, Math.floor(qty || 0));
  // Right-hand sides see the pre-update row, so amazon_stock rises by min(n, stock)
  // while stock drops by n (floored at 0) — a clean transfer with no overshoot.
  const rows = (await db.execute(sql`
    update variants
    set amazon_stock = amazon_stock + least(${n}, stock), stock = greatest(0, stock - ${n}), updated_at = now()
    where id = ${variantId}
    returning stock, amazon_stock`)) as unknown as { stock: number; amazon_stock: number }[];
  if (!rows.length) return { ok: false, error: "Variant not found" };
  revalidatePath("/admin/products");
  return { ok: true, stock: rows[0]!.stock, amazonStock: rows[0]!.amazon_stock };
}

/** Override an order's shipping address (customer correction, bad import, etc.).
 *  Does not reprint an already-purchased label; the admin UI warns when one exists. */
export async function updateShippingAddress(
  orderId: string,
  addr: { name?: string; company?: string; street1?: string; street2?: string; city?: string; state?: string; postalCode?: string; country?: string; phone?: string },
) {
  await requireAdmin();
  await logAudit("update_address", { target: orderId });
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(addr)) {
    const t = (v ?? "").toString().trim();
    if (t) clean[k] = t;
  }
  if (!clean.street1 || !clean.city || !clean.state || !clean.postalCode) {
    return { ok: false as const, error: "Street, city, state, and ZIP are all required." };
  }
  await db
    .update(schema.orders)
    .set({
      shippingAddress: clean,
      ...(clean.name ? { shippingName: clean.name } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId));
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: true as const };
}

/** Resolve an order's ship-to address and parcel weight for EasyPost. */
async function orderShip(orderId: string) {
  const order = await db.query.orders.findFirst({ where: eq(schema.orders.id, orderId) });
  if (!order) return null;
  const addr = order.shippingAddress;
  const w = await db.execute(sql`
    select coalesce(sum(it.quantity * coalesce(v.weight_grams, 2)), 0)::int grams
    from order_items it
    left join lateral (select weight_grams from variants v where v.product_id = it.product_id limit 1) v on true
    where it.order_id = ${orderId}`);
  const grams = Number((w as unknown as { grams: number }[])[0]?.grams ?? 0) || 56;
  const to = {
    name: order.shippingName ?? addr?.name, street1: addr?.street1, street2: addr?.street2,
    city: addr?.city, state: addr?.state, zip: addr?.postalCode, phone: addr?.phone, email: order.email,
  };
  return { order, to, weightOz: toParcelOunces(grams) };
}

/**
 * List buyable carrier services for an order. The admin can override the parcel
 * weight (ounces) and the First-Class envelope type ("Flat" large envelope or
 * "Letter"); without overrides it uses the weight estimated from the items.
 * Returns the estimate so the panel can pre-fill the weight field.
 */
export async function getOrderRates(
  orderId: string,
  weightOz?: number,
  firstClassPackage?: string,
): Promise<{ ok: boolean; error?: string; services?: ServiceRate[]; estimatedOz?: number }> {
  await requireAdmin();
  const s = await orderShip(orderId);
  if (!s) return { ok: false, error: "Order not found." };
  const oz = weightOz && weightOz > 0 ? weightOz : s.weightOz;
  const res = await listServices(s.to, oz, firstClassPackage || undefined);
  if ("error" in res) return { ok: false, error: res.error };
  return { ok: true, services: res.services, estimatedOz: Math.max(1, Math.round(s.weightOz)) };
}

/** Buy a label for a specific service, at an optional overridden weight and envelope type. */
export async function buyOrderLabel(
  orderId: string,
  service: string,
  weightOz?: number,
  firstClassPackage?: string,
): Promise<{ ok: boolean; error?: string; labelUrl?: string; tracking?: string }> {
  await requireAdmin();
  if (!service) return { ok: false, error: "Pick a service to buy." };
  const s = await orderShip(orderId);
  if (!s) return { ok: false, error: "Order not found." };
  const oz = weightOz && weightOz > 0 ? weightOz : s.weightOz;
  const result = await buyLabelForService(s.to, oz, service, firstClassPackage || undefined);
  if ("error" in result) return { ok: false, error: result.error };
  await db.update(schema.orders).set({
    trackingNumber: result.trackingCode,
    shippingLabelUrl: result.labelUrl,
    shippingLabelService: `${result.carrier} ${result.service}`,
    fulfillmentStatus: "shipped",
    updatedAt: new Date(),
  }).where(eq(schema.orders.id, orderId));
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  await emailShipped(orderId);
  return { ok: true, labelUrl: result.labelUrl, tracking: result.trackingCode };
}

/** Mark an order shipped with no carrier label (First-Class stamp, untracked). */
export async function markShippedNoLabel(orderId: string): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  await db.update(schema.orders).set({
    shippingLabelService: "First-Class Mail (stamp, no tracking)",
    trackingNumber: null,
    fulfillmentStatus: "shipped",
    updatedAt: new Date(),
  }).where(eq(schema.orders.id, orderId));
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  await emailShipped(orderId);
  return { ok: true };
}

/** Refund/void a bought label and reset the order so it can ship correctly. */
export async function refundOrderLabel(orderId: string): Promise<{ ok: boolean; error?: string; status?: string }> {
  await requireAdmin();
  const order = await db.query.orders.findFirst({
    where: eq(schema.orders.id, orderId),
    columns: { trackingNumber: true, shippingLabelService: true, staffNote: true },
  });
  if (!order?.trackingNumber) return { ok: false, error: "No label tracking number to refund." };
  if (/first/i.test(order.shippingLabelService ?? "")) {
    return { ok: false, error: "First-Class Mail postage is non-refundable (USPS policy). The label stays valid, print and ship it." };
  }
  const carrier = /ups/i.test(order.shippingLabelService ?? "") ? "UPS" : "USPS";
  const res = await refundLabel(order.trackingNumber, carrier);
  if ("error" in res) return { ok: false, error: res.error };
  const note = `${order.staffNote ? order.staffNote + "\n" : ""}Label refunded (${res.status}); tracking ${order.trackingNumber}.`;
  await db.update(schema.orders).set({
    trackingNumber: null, shippingLabelUrl: null, shippingLabelService: null,
    fulfillmentStatus: "awaiting_processing", staffNote: note, updatedAt: new Date(),
  }).where(eq(schema.orders.id, orderId));
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: true, status: res.status };
}

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

export type ProductInput = {
  name: string;
  slug: string;
  supplier: string;
  supplierUrl: string;
  sku: string;
  price: string;
  compareAt: string;
  cost: string;
  stock: string;
  seedCount: string;
  weightGrams: string;
  enabled: boolean;
  featured: boolean;
  organic: boolean;
  shortDescription: string;
  description: string;
  daysToMaturity: string;
  sun: string;
  latinName: string;
  hardinessZones: string;
  seoTitle: string;
  seoDescription: string;
  imageUrl: string;
};

function productFields(data: ProductInput) {
  const priceCents = Math.round(parseFloat(data.price || "0") * 100) || 0;
  return {
    priceCents,
    row: {
      name: data.name.trim(),
      slug: (data.slug || slugify(data.name)).trim(),
      supplier: data.supplier || null,
      supplierUrl: data.supplierUrl.trim() || null,
      priceFromCents: priceCents,
      compareAtPriceCents: data.compareAt ? Math.round(parseFloat(data.compareAt) * 100) : null,
      enabled: data.enabled,
      featured: data.featured,
      organic: data.organic,
      shortDescription: data.shortDescription.trim() || null,
      description: data.description.trim() || null,
      daysToMaturity: data.daysToMaturity ? parseInt(data.daysToMaturity, 10) : null,
      sun: (data.sun || null) as (typeof schema.sunRequirement.enumValues)[number] | null,
      latinName: data.latinName.trim() || null,
      hardinessZones: data.hardinessZones.trim() || null,
      seoTitle: data.seoTitle.trim() || null,
      seoDescription: data.seoDescription.trim() || null,
      updatedAt: new Date(),
    },
  };
}

/** Email the back-in-stock waitlist for a product, then mark those rows notified. */
async function notifyRestock(productId: string, name: string, slug: string) {
  const pending = await db.query.stockNotifications.findMany({
    where: and(eq(schema.stockNotifications.productId, productId), isNull(schema.stockNotifications.notifiedAt)),
  });
  if (pending.length === 0) return;
  const url = `${SITE_URL}/product/${slug}`;
  for (const n of pending) {
    await sendBackInStock({ email: n.email, productName: name, url });
  }
  await db
    .update(schema.stockNotifications)
    .set({ notifiedAt: new Date() })
    .where(and(eq(schema.stockNotifications.productId, productId), isNull(schema.stockNotifications.notifiedAt)));
}

export async function updateProduct(id: string, data: ProductInput) {
  await requireAdmin();
  const { priceCents, row } = productFields(data);
  await db.update(schema.products).set(row).where(eq(schema.products.id, id));
  const v = await db.query.variants.findFirst({ where: eq(schema.variants.productId, id) });
  const stock = parseInt(data.stock || "0", 10) || 0;
  const costCents = data.cost.trim() ? Math.round(parseFloat(data.cost) * 100) : null;
  const seedCount = data.seedCount.trim() ? parseInt(data.seedCount, 10) : null;
  const weightGrams = data.weightGrams.trim() ? Math.round(parseFloat(data.weightGrams)) : null;
  if (v) {
    await db.update(schema.variants).set({ priceCents, costCents, seedCount, weightGrams, stock, updatedAt: new Date() }).where(eq(schema.variants.id, v.id));
  } else {
    await db.insert(schema.variants).values({ productId: id, sku: data.sku || row.slug, name: "Default", priceCents, costCents, seedCount, weightGrams, stock });
  }
  // Primary image: paste a (licensed) URL; remote images are copied to our storage.
  const newImg = data.imageUrl.trim();
  if (newImg) {
    const existing = await db.query.productImages.findFirst({
      where: eq(schema.productImages.productId, id),
      orderBy: asc(schema.productImages.position),
    });
    if (!existing || existing.url !== newImg) {
      const hosted = (await rehostImage(newImg, row.slug)) ?? newImg;
      if (existing) {
        await db.update(schema.productImages).set({ url: hosted }).where(eq(schema.productImages.id, existing.id));
      } else {
        await db.insert(schema.productImages).values({ productId: id, url: hosted, position: 0 });
      }
    }
  }

  // Restock: 0 → positive triggers the waitlist email.
  if ((v?.stock ?? 0) <= 0 && stock > 0) {
    await notifyRestock(id, row.name, row.slug);
  }
  revalidatePath("/admin/products");
  revalidatePath(`/admin/products/${id}/edit`);
  revalidatePath(`/product/${row.slug}`);
}

export async function createProduct(data: ProductInput): Promise<{ id: string }> {
  await requireAdmin();
  const { priceCents, row } = productFields(data);
  const sku = data.sku.trim() || `WC-${Date.now()}`;
  const [p] = await db
    .insert(schema.products)
    .values({ ...row, sku, kind: "seed" })
    .returning({ id: schema.products.id });
  if (!p) throw new Error("create failed");
  await db.insert(schema.variants).values({
    productId: p.id,
    sku,
    name: "Default",
    priceCents,
    costCents: data.cost.trim() ? Math.round(parseFloat(data.cost) * 100) : null,
    seedCount: data.seedCount.trim() ? parseInt(data.seedCount, 10) : null,
    weightGrams: data.weightGrams.trim() ? Math.round(parseFloat(data.weightGrams)) : null,
    stock: parseInt(data.stock || "0", 10) || 0,
  });
  if (data.imageUrl.trim()) {
    // Pull the photo onto our own Storage so we don't depend on a supplier CDN.
    const original = data.imageUrl.trim();
    const url = (await rehostImage(original, row.slug)) ?? original;
    await db.insert(schema.productImages).values({ productId: p.id, url, position: 0 });
  }
  revalidatePath("/admin/products");
  return { id: p.id };
}

/** Draft several products at once, one per URL (capped). */
export async function draftProductsBulk(input: {
  urls: string[];
  licensed: boolean;
  base: ProductInput;
}): Promise<{ url: string; result?: ImportResult; error?: string }[]> {
  await requireAdmin();
  const urls = input.urls.map((u) => u.trim()).filter(Boolean).slice(0, 10);
  const out: { url: string; result?: ImportResult; error?: string }[] = [];
  const CONCURRENCY = 3;
  for (let i = 0; i < urls.length; i += CONCURRENCY) {
    const batch = await Promise.all(
      urls.slice(i, i + CONCURRENCY).map(async (url) => {
        try {
          const result = await runImport({ urls: [url], text: "", licensed: input.licensed, base: input.base });
          return { url, result };
        } catch (e) {
          return { url, error: (e as Error).message };
        }
      }),
    );
    out.push(...batch);
  }
  return out;
}

/** Create many drafts at once, disabled by default so nothing goes live unreviewed. */
export async function createProductsBulk(drafts: ProductInput[]): Promise<{ ids: string[] }> {
  await requireAdmin();
  const ids: string[] = [];
  for (const d of drafts) {
    const { id } = await createProduct({ ...d, enabled: false });
    ids.push(id);
  }
  revalidatePath("/admin/products");
  return { ids };
}

/** Upload a local image file (admin) to Storage; returns its public URL to drop in the form. */
export async function uploadProductImage(formData: FormData): Promise<{ url: string }> {
  await requireAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("No file provided.");
  if (!file.type.startsWith("image/")) throw new Error("That file isn't an image.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Image too large (max 12 MB).");
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "") || "jpg";
  const base =
    file.name.toLowerCase().replace(/\.[^.]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "image";
  const path = `uploads/${base}-${bytes.byteLength}.${ext}`;
  const url = await putImage(bytes, path, file.type || contentType(ext));
  if (!url) throw new Error("Upload failed, storage isn't configured.");
  return { url };
}

export async function draftProductFromSources(input: {
  urls: string[];
  text: string;
  licensed: boolean;
  base: ProductInput;
}): Promise<ImportResult> {
  await requireAdmin();
  return runImport(input);
}

export async function enrichProduct(productId: string): Promise<Enrichment> {
  await requireAdmin();
  const p = await db.query.products.findFirst({
    where: eq(schema.products.id, productId),
    columns: { name: true, description: true, latinName: true },
  });
  if (!p) throw new Error("Product not found.");
  return generateEnrichment({ name: p.name, description: p.description ?? "", latinName: p.latinName });
}

export async function generateSeo(productId: string): Promise<{ seoTitle: string; seoDescription: string }> {
  await requireAdmin();
  const p = await db.query.products.findFirst({
    where: eq(schema.products.id, productId),
    columns: { name: true, description: true },
  });
  if (!p) throw new Error("Product not found.");
  return generateSeoFor({ name: p.name, description: p.description ?? "" });
}

export async function applySeo(productId: string, seoTitle: string, seoDescription: string) {
  await requireAdmin();
  await db
    .update(schema.products)
    .set({ seoTitle: seoTitle.trim() || null, seoDescription: seoDescription.trim() || null, updatedAt: new Date() })
    .where(eq(schema.products.id, productId));
  const prod = await db.query.products.findFirst({ where: eq(schema.products.id, productId), columns: { slug: true } });
  revalidatePath("/admin/seo");
  if (prod) revalidatePath(`/product/${prod.slug}`);
}

/** Draft SEO for many products at once (capped, limited concurrency). */
export async function generateSeoBatch(ids: string[]): Promise<{ id: string; seoTitle: string; seoDescription: string }[]> {
  await requireAdmin();
  const capped = ids.slice(0, 60);
  const products = await db.query.products.findMany({
    where: inArray(schema.products.id, capped),
    columns: { id: true, name: true, description: true },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const out: { id: string; seoTitle: string; seoDescription: string }[] = [];
  const CONC = 5;
  for (let i = 0; i < capped.length; i += CONC) {
    const chunk = capped.slice(i, i + CONC);
    const res = await Promise.all(
      chunk.map(async (id) => {
        const p = byId.get(id);
        if (!p) return null;
        try {
          const r = await generateSeoFor({ name: p.name, description: p.description ?? "" });
          return { id, seoTitle: r.seoTitle, seoDescription: r.seoDescription };
        } catch {
          return null;
        }
      }),
    );
    for (const r of res) if (r) out.push(r);
  }
  return out;
}

export async function applySeoBatch(items: { id: string; seoTitle: string; seoDescription: string }[]): Promise<{ applied: number }> {
  await requireAdmin();
  for (const it of items) {
    await db
      .update(schema.products)
      .set({ seoTitle: it.seoTitle.trim() || null, seoDescription: it.seoDescription.trim() || null, updatedAt: new Date() })
      .where(eq(schema.products.id, it.id));
  }
  revalidatePath("/admin/seo");
  return { applied: items.length };
}

/** Apply a proposed price to a product: updates the product and its variants. */
export async function applyPrice(productId: string, cents: number): Promise<void> {
  await requireAdmin();
  if (!Number.isFinite(cents) || cents <= 0) throw new Error("Invalid price.");
  const c = Math.round(cents);
  await db.update(schema.products).set({ priceFromCents: c, updatedAt: new Date() }).where(eq(schema.products.id, productId));
  await db.update(schema.variants).set({ priceCents: c, updatedAt: new Date() }).where(eq(schema.variants.productId, productId));
  const prod = await db.query.products.findFirst({ where: eq(schema.products.id, productId), columns: { slug: true } });
  revalidatePath("/admin/pricing");
  revalidatePath("/admin/margins");
  revalidatePath("/admin/products");
  if (prod) revalidatePath(`/product/${prod.slug}`);
}

/**
 * Apply many proposed prices at once (approve-to-apply). Uses two bulk SQL
 * updates so a full catalog-wide repricing (hundreds of items) applies in one
 * fast round trip instead of thousands of sequential queries. Product pages are
 * server-rendered on demand, so they pick up new prices without revalidation.
 */
export async function applyPriceBatch(items: { id: string; cents: number }[]): Promise<{ applied: number }> {
  await requireAdmin();
  const clean = items
    .filter((it) => it.id && Number.isFinite(it.cents) && it.cents > 0)
    .map((it) => ({ id: it.id, cents: Math.round(it.cents) }));
  if (clean.length === 0) return { applied: 0 };

  const tuples = clean.map((it) => sql`(${it.id}::uuid, ${it.cents}::int)`);
  const values = sql.join(tuples, sql`, `);
  await db.execute(sql`
    update products as p set price_from_cents = c.cents, updated_at = now()
    from (values ${values}) as c(id, cents) where p.id = c.id`);
  await db.execute(sql`
    update variants as v set price_cents = c.cents, updated_at = now()
    from (values ${values}) as c(id, cents) where v.product_id = c.id`);

  revalidatePath("/admin/pricing");
  revalidatePath("/admin/margins");
  revalidatePath("/admin/products");
  revalidatePath("/shop");
  return { applied: clean.length };
}

// ---- Journal (blog) authoring --------------------------------------------

export type JournalInput = {
  id?: string;
  title: string;
  slug: string;
  dek: string;
  category: string;
  bodyHtml: string;
  faqs: { q: string; a: string }[];
  readingMinutes: number;
  productId?: string | null; // set for variety Grower's Guides (product <-> guide cross-link)
};

/** Draft a full post with Claude from a topic. Review before saving. */
export async function generateJournalDraft(topic: string): Promise<GeneratedPost> {
  await requireAdmin();
  if (!topic.trim()) throw new Error("Enter a topic to write about.");
  return generateJournalPost(topic);
}

/** Products a Grower's Guide can be written for (enabled seeds), name + slug for a picker. */
export async function listGuideableProducts(): Promise<{ id: string; name: string; slug: string }[]> {
  await requireAdmin();
  const rows = (await db.execute(sql`
    select id, name, slug from products
    where enabled = true and kind = 'seed' and sku not like 'BUNDLE-%'
    order by name`)) as unknown as { id: string; name: string; slug: string }[];
  return rows;
}

/**
 * Draft a variety Grower's Guide with Claude, grounded in the product's real catalog
 * data (so it cannot invent variety facts and links to the listing). Optional grower
 * notes are woven in as first-hand farm experience. Review before saving.
 */
export async function generateVarietyGuideDraft(
  productId: string,
  growerNotes?: string,
): Promise<GeneratedGuide & { productId: string }> {
  await requireAdmin();
  const row = (await db.execute(sql`
    select name, slug, latin_name, days_to_maturity, organic, description, short_description
    from products where id = ${productId} and enabled = true`)) as unknown as {
      name: string; slug: string; latin_name: string | null; days_to_maturity: number | null;
      organic: boolean; description: string | null; short_description: string | null;
    }[];
  const p = row[0];
  if (!p) throw new Error("Product not found.");
  // Reuse the catalog loader for computed heat (Scoville) + category context.
  const full = await getProductBySlug(p.slug);
  const heatLabel = full?.heat ? HEAT_LEVELS.find((h) => h.key === full.heat!.level)?.label ?? null : null;
  const guide = await generateVarietyGuide({
    name: p.name,
    productUrl: `/product/${p.slug}`,
    latinName: p.latin_name,
    daysToMaturity: p.days_to_maturity,
    shuLow: full?.heat?.shuLow ?? null,
    shuHigh: full?.heat?.shuHigh ?? null,
    heatLabel,
    organic: p.organic,
    seedsPerPacket: full?.seedCount ?? null,
    description: p.short_description || p.description,
    growerNotes: growerNotes?.trim() || null,
  });
  return { ...guide, productId };
}

/** Make a slug unique against existing journal_posts rows. */
async function uniqueSlug(base: string, ignoreId?: string): Promise<string> {
  const root = slugify(base) || "post";
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? root : `${root}-${n}`;
    const existing = await db.query.journalPosts.findFirst({
      where: eq(schema.journalPosts.slug, candidate),
      columns: { id: true },
    });
    if (!existing || existing.id === ignoreId) return candidate;
  }
  return `${root}-${root.length}`;
}

export async function saveJournalPost(input: JournalInput): Promise<{ id: string; slug: string }> {
  await requireAdmin();
  if (!input.title.trim() || !input.bodyHtml.trim()) throw new Error("Title and body are required.");
  const slug = await uniqueSlug(input.slug || input.title, input.id);
  const values = {
    slug,
    title: input.title.trim(),
    dek: input.dek.trim(),
    category: input.category.trim() || "Growing",
    bodyHtml: input.bodyHtml,
    faqs: (input.faqs ?? []).filter((f) => f.q.trim() && f.a.trim()),
    readingMinutes: Math.max(3, Math.round(input.readingMinutes) || 5),
    updatedAt: new Date(),
    // Only touch product_id when the caller supplies it, so editing a generic post
    // never wipes a guide's link and a guide keeps its link across edits.
    ...(input.productId !== undefined ? { productId: input.productId } : {}),
  };
  let id = input.id;
  if (id) {
    await db.update(schema.journalPosts).set(values).where(eq(schema.journalPosts.id, id));
  } else {
    const [row] = await db.insert(schema.journalPosts).values(values).returning({ id: schema.journalPosts.id });
    if (!row) throw new Error("Failed to create post.");
    id = row.id;
  }
  revalidatePath("/admin/journal");
  revalidatePath("/journal");
  revalidatePath(`/journal/${slug}`);
  return { id: id!, slug };
}

export async function setJournalPublished(id: string, publish: boolean): Promise<void> {
  await requireAdmin();
  const post = await db.query.journalPosts.findFirst({
    where: eq(schema.journalPosts.id, id),
    columns: { slug: true, publishedAt: true, productId: true },
  });
  if (!post) throw new Error("Post not found.");
  await db
    .update(schema.journalPosts)
    .set({
      status: publish ? "published" : "draft",
      publishedAt: publish ? post.publishedAt ?? new Date() : post.publishedAt,
      publishAt: null, // publishing or reverting to draft clears any pending schedule
      updatedAt: new Date(),
    })
    .where(eq(schema.journalPosts.id, id));
  revalidatePath("/admin/journal");
  revalidatePath("/journal");
  revalidatePath(`/journal/${post.slug}`);
  // If this is a variety guide, refresh its linked (statically-rendered) product page
  // so the cross-link appears/disappears right away.
  if (post.productId) {
    const prod = (await db.execute(sql`select slug from products where id = ${post.productId}`)) as unknown as { slug: string }[];
    if (prod[0]) revalidatePath(`/product/${prod[0].slug}`);
  }
}

/**
 * Schedule a draft to go live at a given time (the release-cycle control). A past
 * or now time publishes immediately; a future time queues it for the daily cron.
 * Pass null to clear the schedule and return the post to a plain draft.
 */
export async function scheduleJournalPost(id: string, iso: string | null): Promise<void> {
  await requireAdmin();
  const post = await db.query.journalPosts.findFirst({
    where: eq(schema.journalPosts.id, id),
    columns: { slug: true, publishedAt: true },
  });
  if (!post) throw new Error("Post not found.");

  if (!iso) {
    await db.update(schema.journalPosts).set({ status: "draft", publishAt: null, updatedAt: new Date() }).where(eq(schema.journalPosts.id, id));
  } else {
    const when = new Date(iso);
    if (Number.isNaN(when.getTime())) throw new Error("Invalid date.");
    const now = new Date();
    if (when <= now) {
      await db.update(schema.journalPosts)
        .set({ status: "published", publishedAt: post.publishedAt ?? now, publishAt: null, updatedAt: now })
        .where(eq(schema.journalPosts.id, id));
    } else {
      await db.update(schema.journalPosts)
        .set({ status: "scheduled", publishAt: when, updatedAt: now })
        .where(eq(schema.journalPosts.id, id));
    }
  }
  revalidatePath("/admin/journal");
  revalidatePath("/journal");
  revalidatePath(`/journal/${post.slug}`);
}

export async function deleteJournalPost(id: string): Promise<void> {
  await requireAdmin();
  const post = await db.query.journalPosts.findFirst({
    where: eq(schema.journalPosts.id, id),
    columns: { slug: true },
  });
  await db.delete(schema.journalPosts).where(eq(schema.journalPosts.id, id));
  revalidatePath("/admin/journal");
  revalidatePath("/journal");
  if (post) revalidatePath(`/journal/${post.slug}`);
}

// ---- Sourcing: vendor offerings -------------------------------------------

export type OfferingInput = {
  vendorId: string;
  productId: string; // our catalog product this offering sources ("" if unlinked)
  variety: string;
  crop: string;
  url: string;
  packLabel: string;
  seedCount: string; // optional explicit count
  weightGrams: string; // optional explicit weight
  seedsPerGram: string; // optional override
  price: string; // dollars
  untreated: boolean;
  organic: boolean;
  inStock: boolean;
};

function offeringValues(data: OfferingInput) {
  if (!data.vendorId) throw new Error("Pick a vendor.");
  if (!data.variety.trim()) throw new Error("Enter the variety.");
  const priceCents = Math.round((parseFloat(data.price) || 0) * 100);
  if (priceCents <= 0) throw new Error("Enter a price.");

  let seedCount = data.seedCount.trim() ? parseInt(data.seedCount, 10) : null;
  let weightGrams = data.weightGrams.trim() ? parseFloat(data.weightGrams) : null;
  // If neither count nor weight was entered, try to read them from the pack label.
  if (!seedCount && !weightGrams && data.packLabel.trim()) {
    const parsed = parsePack(data.packLabel);
    if (parsed.seedCount) seedCount = parsed.seedCount;
    if (parsed.weightGrams) weightGrams = parsed.weightGrams;
  }
  return {
    vendorId: data.vendorId,
    productId: data.productId.trim() || null,
    variety: data.variety.trim(),
    crop: data.crop.trim() || null,
    url: data.url.trim() || null,
    packLabel: data.packLabel.trim() || null,
    seedCount: seedCount && seedCount > 0 ? seedCount : null,
    weightGrams: weightGrams && weightGrams > 0 ? weightGrams : null,
    seedsPerGram: data.seedsPerGram.trim() ? parseFloat(data.seedsPerGram) : null,
    priceCents,
    untreated: data.untreated,
    organic: data.organic,
    inStock: data.inStock,
    lastCheckedAt: new Date(),
  };
}

export async function addVendorOffering(data: OfferingInput): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  let values;
  try {
    values = offeringValues(data); // throws with a friendly message on missing vendor/variety/price
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  await db.insert(schema.vendorOfferings).values(values);
  revalidatePath("/admin/sourcing");
  return { ok: true };
}

export type VendorInput = { name: string; url: string; freeShip: string; preferenceRank: string; notes: string };

/** Add a new vendor (source). */
export async function createVendor(input: VendorInput): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  if (!input.name.trim()) return { ok: false, error: "Enter a vendor name." };
  await db.insert(schema.vendors).values({
    name: input.name.trim(),
    url: input.url.trim() || null,
    freeShipThresholdCents: input.freeShip.trim() ? Math.round((parseFloat(input.freeShip) || 0) * 100) : null,
    preferenceRank: input.preferenceRank.trim() ? parseInt(input.preferenceRank, 10) || 100 : 100,
    notes: input.notes.trim() || null,
  });
  revalidatePath("/admin/sourcing");
  return { ok: true };
}

export async function updateVendorOffering(id: string, data: OfferingInput): Promise<void> {
  await requireAdmin();
  await db.update(schema.vendorOfferings).set({ ...offeringValues(data), updatedAt: new Date() }).where(eq(schema.vendorOfferings.id, id));
  revalidatePath("/admin/sourcing");
}

export async function linkOffering(id: string, productId: string): Promise<void> {
  await requireAdmin();
  await db.update(schema.vendorOfferings).set({ productId: productId || null, updatedAt: new Date() }).where(eq(schema.vendorOfferings.id, id));
  revalidatePath("/admin/sourcing");
}

/** Accept a monthly-refresh proposal: apply the proposed price/stock, clear it. */
export async function acceptOfferingProposal(id: string): Promise<void> {
  await requireAdmin();
  const o = await db.query.vendorOfferings.findFirst({
    where: eq(schema.vendorOfferings.id, id),
    columns: { proposedPriceCents: true, proposedInStock: true, priceCents: true, inStock: true },
  });
  if (!o) return;
  await db.update(schema.vendorOfferings).set({
    priceCents: o.proposedPriceCents ?? o.priceCents,
    inStock: o.proposedInStock ?? o.inStock,
    proposedPriceCents: null, proposedInStock: null, checkNote: null, updatedAt: new Date(),
  }).where(eq(schema.vendorOfferings.id, id));
  revalidatePath("/admin/sourcing");
}

/** Dismiss a proposal: clear it, keep current values. */
export async function dismissOfferingProposal(id: string): Promise<void> {
  await requireAdmin();
  await db.update(schema.vendorOfferings).set({ proposedPriceCents: null, proposedInStock: null, checkNote: null, updatedAt: new Date() }).where(eq(schema.vendorOfferings.id, id));
  revalidatePath("/admin/sourcing");
}

export async function setOfferingStock(id: string, inStock: boolean): Promise<void> {
  await requireAdmin();
  await db.update(schema.vendorOfferings).set({ inStock, lastCheckedAt: new Date(), updatedAt: new Date() }).where(eq(schema.vendorOfferings.id, id));
  revalidatePath("/admin/sourcing");
}

/**
 * Promote a vendor offering into the Wayland catalog: create a draft product from
 * its variety and link every size this vendor offers for that variety to it, so
 * the buy plan and margins can use them. Returns the new product to finish.
 */
export async function promoteOfferingToCatalog(offeringId: string): Promise<{ ok: boolean; error?: string; productId?: string; productName?: string }> {
  await requireAdmin();
  const off = await db.query.vendorOfferings.findFirst({
    where: eq(schema.vendorOfferings.id, offeringId),
    columns: { variety: true, url: true, vendorId: true, productId: true, organic: true },
  });
  if (!off) return { ok: false, error: "Offering not found." };
  if (off.productId) return { ok: false, error: "This variety is already linked to a product." };
  const vendor = await db.query.vendors.findFirst({ where: eq(schema.vendors.id, off.vendorId), columns: { name: true } });

  const name = off.variety.trim();
  let slug = slugify(name) || "product";
  for (let n = 2; n < 60; n++) {
    const ex = await db.query.products.findFirst({ where: eq(schema.products.slug, slug), columns: { id: true } });
    if (!ex) break;
    slug = `${slugify(name)}-${n}`;
  }
  let sku = ("SRC-" + slugify(name)).toUpperCase().slice(0, 40);
  for (let n = 2; n < 60; n++) {
    const ex = await db.query.products.findFirst({ where: eq(schema.products.sku, sku), columns: { id: true } });
    if (!ex) break;
    sku = (`SRC-${slugify(name)}-${n}`).toUpperCase().slice(0, 40);
  }

  const [prod] = await db.insert(schema.products).values({
    sku, name, slug, enabled: false, organic: Boolean(off.organic),
    supplier: vendor?.name ?? null, supplierUrl: off.url ?? null,
  }).returning({ id: schema.products.id });
  if (!prod) return { ok: false, error: "Could not create the product." };

  await db.insert(schema.variants).values({ productId: prod.id, sku, name: "Default", priceCents: 0, stock: 0 });
  // Link every size this vendor offers for the variety to the new product.
  await db.update(schema.vendorOfferings)
    .set({ productId: prod.id, updatedAt: new Date() })
    .where(and(eq(schema.vendorOfferings.vendorId, off.vendorId), eq(schema.vendorOfferings.variety, off.variety)));

  revalidatePath("/admin/sourcing");
  revalidatePath("/admin/products");
  return { ok: true, productId: prod.id, productName: name };
}

export async function deleteVendorOffering(id: string): Promise<void> {
  await requireAdmin();
  await db.delete(schema.vendorOfferings).where(eq(schema.vendorOfferings.id, id));
  revalidatePath("/admin/sourcing");
}

/**
 * AI import: read a vendor page/price-list (pasted text and/or URLs) and return
 * extracted offerings as editable drafts. Nothing is saved; the admin reviews
 * and adds. `sources` is free text: lines beginning with http are fetched, the
 * rest is treated as pasted content.
 */
export async function importOfferingsDraft(vendorId: string, cropHint: string, sources: string): Promise<{ drafts: OfferingInput[]; notes: string[] }> {
  await requireAdmin();
  const vendor = await db.query.vendors.findFirst({ where: eq(schema.vendors.id, vendorId), columns: { name: true } });
  if (!vendor) throw new Error("Pick a vendor.");
  const lines = sources.split("\n").map((l) => l.trim());
  const urls = lines.filter((l) => /^https?:\/\//i.test(l));
  const text = lines.filter((l) => !/^https?:\/\//i.test(l)).join("\n");
  const { offerings, notes } = await extractOfferings({ vendorName: vendor.name, cropHint: cropHint.trim(), urls, text });
  // Auto-suggest a catalog product per offering by name overlap (editable later).
  const products = await db.query.products.findMany({ columns: { id: true, name: true } });
  const matchProduct = (variety: string): string => {
    const norm = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2));
    const vt = norm(variety);
    if (vt.size === 0) return "";
    let bestId = "", best = 0;
    for (const p of products) {
      const pt = norm(p.name);
      let inter = 0;
      for (const w of vt) if (pt.has(w)) inter++;
      const score = inter / Math.max(1, Math.min(vt.size, pt.size));
      if (score > best) { best = score; bestId = p.id; }
    }
    return best >= 0.5 ? bestId : "";
  };
  const drafts: OfferingInput[] = offerings.map((o) => ({
    vendorId,
    productId: matchProduct(o.variety),
    variety: o.variety,
    crop: o.crop || cropHint.trim(),
    url: o.url,
    packLabel: o.packLabel,
    seedCount: o.seedCount,
    weightGrams: o.weightGrams,
    seedsPerGram: o.seedsPerGram,
    price: o.price,
    untreated: !o.treated,
    organic: o.organic,
    inStock: o.inStock,
  }));
  return { drafts, notes };
}

export async function addVendorOfferingsBatch(items: OfferingInput[]): Promise<{ added: number }> {
  await requireAdmin();
  let added = 0;
  for (const it of items) {
    try { await db.insert(schema.vendorOfferings).values(offeringValues(it)); added++; }
    catch { /* skip rows that fail validation (e.g. missing price) */ }
  }
  revalidatePath("/admin/sourcing");
  return { added };
}

export async function createDiscountAction(input: CreateDiscountInput) {
  await requireAdmin();
  await createDiscount(input);
  revalidatePath("/admin/discounts");
}

export async function toggleDiscount(promoId: string, active: boolean) {
  await requireAdmin();
  await setDiscountActive(promoId, active);
  revalidatePath("/admin/discounts");
}

export async function deleteOrder(orderId: string) {
  await requireAdmin();
  await db.delete(schema.orders).where(eq(schema.orders.id, orderId)); // cascades to items/refunds
  revalidatePath("/admin/orders");
  // Navigation happens client-side after this resolves (see delete-order.tsx).
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

// --- standalone (non-order) shipping --------------------------------------
// Buy USPS postage for anything that isn't a store order (promo mail, samples,
// returns), optionally booking the cost to Schedule F freight.
export type ShipTo = ToAddress;

export async function getShipmentRates(
  to: ShipTo,
  weightOz: number,
  envelope: "Flat" | "Letter",
): Promise<{ ok: boolean; services?: ServiceRate[]; error?: string }> {
  await requireAdmin();
  if (!to.street1?.trim() || !to.zip?.trim()) return { ok: false, error: "Enter at least a street address and ZIP." };
  const r = await listServices(to, Math.max(1, weightOz || 1), envelope);
  if ("error" in r) return { ok: false, error: r.error };
  return { ok: true, services: r.services };
}

export async function buyShipmentLabel(
  to: ShipTo,
  weightOz: number,
  service: string,
  envelope: "Flat" | "Letter",
  recordExpense: boolean,
): Promise<{ ok: boolean; labelUrl?: string | null; tracking?: string; carrier?: string; service?: string; rateCents?: number; error?: string }> {
  await requireAdmin();
  await logAudit("buy_shipment_label", { detail: service });
  if (!to.street1?.trim() || !to.zip?.trim()) return { ok: false, error: "Enter at least a street address and ZIP." };
  const res = await buyLabelForService(to, Math.max(1, weightOz || 1), service, envelope);
  if ("error" in res) return { ok: false, error: res.error };

  if (recordExpense) {
    const who = to.name?.trim() || "recipient";
    const [po] = await db
      .insert(schema.purchaseOrders)
      .values({
        vendorName: "USPS (EasyPost)",
        status: "received",
        placedAt: new Date(),
        totalCents: res.rateCents,
        source: "shipping_label",
        trackingNumber: res.trackingCode || null,
        notes: `Outbound postage: ${res.carrier} ${res.service} to ${who}.`,
      })
      .returning({ id: schema.purchaseOrders.id });
    if (po) {
      await db.insert(schema.purchaseOrderItems).values({
        purchaseOrderId: po.id,
        description: `Postage: ${res.carrier} ${res.service} to ${who}`,
        quantity: 1,
        unitPriceCents: res.rateCents,
        scheduleFCategory: "freight",
      });
    }
    revalidatePath("/admin/taxes");
    revalidatePath("/admin/purchase-orders");
  }

  return { ok: true, labelUrl: res.labelUrl, tracking: res.trackingCode, carrier: res.carrier, service: res.service, rateCents: res.rateCents };
}
