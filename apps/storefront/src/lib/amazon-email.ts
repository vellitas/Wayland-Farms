import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { db, sql, schema } from "@wayland/db";
import { stripHtml, type InboundEmail } from "./receipts";

/**
 * Parse a forwarded Amazon seller order-notification email into a sales order in
 * our orders table (channel = "amazon"), keyed by the Amazon order number. This is
 * the no-API path: no SP-API approval needed, the owner just forwards the order to
 * amazon@waylandfarms.com. Dedup is by external_id, so re-forwarding is safe.
 */

const client = new Anthropic(); // reads ANTHROPIC_API_KEY
const MODEL = "claude-opus-4-8";

// Normalized, meaningful words of a product/line name (drops form words so a vendor's
// "German Pink Heirloom Tomato Seeds" matches our "German Pink Heirloom Organic Tomato Seeds").
const nameTokens = (s: string): string[] => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(seeds?|organic|f1|hybrid|op|the|a|of|wayland|chiles)\b/g, " ")
  .split(/\s+/).filter(Boolean);

export type AmazonParsedItem = { description: string; sku: string; quantity: number; unitPriceCents: number };
export type AmazonParsedOrder = {
  isAmazonOrder: boolean;
  orderNumber: string;
  orderDate: string; // yyyy-mm-dd or ""
  fulfillmentChannel: string; // "FBA" (Amazon ships) | "FBM" (we ship)
  currency: string; // "usd" | "cad" | ...
  buyerName: string;
  street1: string; street2: string; city: string; state: string; postalCode: string; country: string;
  items: AmazonParsedItem[];
  subtotalCents: number; shippingCents: number; taxCents: number; totalCents: number;
};

const SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    isAmazonOrder: { type: "boolean" },
    orderNumber: { type: "string" },
    orderDate: { type: "string" },
    fulfillmentChannel: { type: "string", enum: ["FBA", "FBM"] },
    currency: { type: "string" },
    buyerName: { type: "string" },
    street1: { type: "string" }, street2: { type: "string" }, city: { type: "string" },
    state: { type: "string" }, postalCode: { type: "string" }, country: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          description: { type: "string" }, sku: { type: "string" },
          quantity: { type: "integer" }, unitPriceCents: { type: "integer" },
        },
        required: ["description", "sku", "quantity", "unitPriceCents"],
      },
    },
    subtotalCents: { type: "integer" }, shippingCents: { type: "integer" }, taxCents: { type: "integer" }, totalCents: { type: "integer" },
  },
  required: ["isAmazonOrder", "orderNumber", "orderDate", "fulfillmentChannel", "currency", "buyerName", "street1", "street2", "city", "state", "postalCode", "country", "items", "subtotalCents", "shippingCents", "taxCents", "totalCents"],
} as const;

const SYSTEM = `You read ONE forwarded Amazon SELLER order-notification email (e.g. "You have a new order", "Sold, ship now") and extract it as structured data for the seller to fulfill. Facts only from the email; never invent.
- orderNumber: the Amazon order id, usually like 123-1234567-1234567. Keep the exact format.
- orderDate: order/purchase date as YYYY-MM-DD if shown, else "".
- fulfillmentChannel: "FBA" if the email says Fulfilled by Amazon / Amazon will ship; "FBM" if it is merchant-fulfilled (a "ship now" / you-ship notification). Default "FBM" when unclear.
- currency: ISO lowercase from the amounts ("usd", "cad", ...). Default "usd" if unclear.
- buyerName + street1, street2, city, state, postalCode, country: the SHIP-TO address. Leave "" for any part not shown. country as 2-letter code (US, CA).
- items: one per line. description = the product title; sku = the seller SKU if shown (else the ASIN, else ""); quantity (integer); unitPriceCents = price of ONE unit in integer cents (if only a line total is shown, divide by quantity).
- subtotalCents, shippingCents, taxCents, totalCents: integer cents; 0 if not shown.
- isAmazonOrder: true only if this really is an Amazon order notification; false otherwise (then items empty).
Never use em-dashes.`;

export async function parseAmazonOrderEmail(email: InboundEmail): Promise<AmazonParsedOrder> {
  const body = (email.text && email.text.trim()) ? email.text : (email.html ? stripHtml(email.html) : "");
  const content: Anthropic.ContentBlockParam[] = [{ type: "text", text: `From: ${email.from ?? ""}\nSubject: ${email.subject ?? ""}\n\n${body}` }];
  for (const a of email.attachments ?? []) {
    const ct = (a.contentType || "").toLowerCase();
    if (ct.includes("pdf")) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.content } });
  }
  const response = await client.messages.create({
    model: MODEL, max_tokens: 3000, thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM }],
    messages: [{ role: "user", content }],
  });
  const block = response.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("Amazon parser returned no structured output.");
  return JSON.parse(block.text) as AmazonParsedOrder;
}

export type AmazonIngestResult = { id: string; orderNumber: string; items: number; isAmazonOrder: boolean; duplicate?: boolean };

/** Parse an Amazon order email and persist it as a sales order (channel=amazon). */
export async function ingestAmazonOrderEmail(email: InboundEmail): Promise<AmazonIngestResult> {
  const p = await parseAmazonOrderEmail(email);
  if (!p.isAmazonOrder || !p.orderNumber.trim()) return { id: "", orderNumber: p.orderNumber, items: 0, isAmazonOrder: false };

  const dup = (await db.execute(sql`select id from orders where external_id = ${p.orderNumber} limit 1`)) as unknown as { id: string }[];
  if (dup.length) return { id: dup[0]!.id, orderNumber: p.orderNumber, items: 0, isAmazonOrder: true, duplicate: true };

  const vrows = (await db.execute(sql`select v.id, v.sku, v.name variant_name, v.product_id, p.name product_name from variants v join products p on p.id = v.product_id`)) as unknown as { id: string; sku: string; variant_name: string; product_id: string; product_name: string }[];
  const bySku = new Map(vrows.map((v) => [v.sku, v]));
  // Amazon SellerSKUs don't match our internal SKUs, so SKU lookup usually misses.
  // Fall back to a conservative product-name match (distinct tokens, single best
  // over 0.6), picking a variant of the matched product when it has exactly one.
  const byProduct = new Map<string, { name: string; tokens: Set<string>; variants: typeof vrows }>();
  for (const v of vrows) {
    const e = byProduct.get(v.product_id) ?? { name: v.product_name, tokens: new Set(nameTokens(v.product_name)), variants: [] as typeof vrows };
    e.variants.push(v);
    byProduct.set(v.product_id, e);
  }
  const matchByName = (desc: string): typeof vrows[number] | undefined => {
    const t = new Set(nameTokens(desc));
    if (t.size === 0) return undefined;
    let best: { pid: string; score: number } | null = null, tie = false;
    for (const [pid, e] of byProduct) {
      const inter = [...e.tokens].filter((x) => t.has(x)).length;
      const score = e.tokens.size ? inter / Math.max(t.size, e.tokens.size) : 0;
      if (!best || score > best.score) { best = { pid, score }; tie = false; }
      else if (score === best.score) tie = true;
    }
    if (!best || best.score < 0.6 || tie) return undefined;
    const e = byProduct.get(best.pid)!;
    return e.variants.length === 1 ? e.variants[0] : ({ ...e.variants[0]!, id: "", variant_name: "" }); // product match; variant only if unambiguous
  };

  const nextNum = Number(((await db.execute(sql`select coalesce(max(order_number), 1000)::int + 1 as next from orders`)) as unknown as { next: number }[])[0]?.next ?? 1001);
  const address = { name: p.buyerName, street1: p.street1, street2: p.street2, city: p.city, state: p.state, postalCode: p.postalCode, country: p.country };
  const cleanAddr = Object.fromEntries(Object.entries(address).filter(([, v]) => (v ?? "").toString().trim()));
  const subtotal = p.subtotalCents || p.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
  const fba = p.fulfillmentChannel?.toUpperCase() === "FBA";

  const [order] = await db.insert(schema.orders).values({
    orderNumber: nextNum,
    displayNumber: p.orderNumber,
    channel: "amazon",
    externalId: p.orderNumber,
    email: `amazon-${p.orderNumber}@marketplace.invalid`, // Amazon gives no usable email
    paymentStatus: "paid",
    fulfillmentStatus: "awaiting_processing",
    subtotalCents: subtotal,
    shippingCents: p.shippingCents || 0,
    taxCents: p.taxCents || 0,
    totalCents: p.totalCents || subtotal + (p.shippingCents || 0) + (p.taxCents || 0),
    currency: (p.currency || "usd").toLowerCase(),
    shippingName: p.buyerName || null,
    shippingAddress: cleanAddr,
    staffNote: `Amazon ${fba ? "FBA" : "FBM"}`,
    ...(p.orderDate && /^\d{4}-\d{2}-\d{2}$/.test(p.orderDate) ? { createdAt: new Date(p.orderDate + "T12:00:00Z") } : {}),
  }).returning({ id: schema.orders.id });

  for (const it of p.items) {
    const match = (it.sku ? bySku.get(it.sku) : undefined) ?? matchByName(it.description);
    const qty = it.quantity > 0 ? it.quantity : 1;
    await db.insert(schema.orderItems).values({
      orderId: order!.id,
      productId: match?.product_id ?? null,
      variantId: match?.id || null, // "" from a product-only name match => no specific variant
      sku: it.sku || "AMZN",
      name: it.description || match?.product_name || it.sku || "item",
      variantName: match?.variant_name || null,
      quantity: qty,
      unitPriceCents: Math.max(0, it.unitPriceCents),
    });
    // Draw down the right pool: FBA sales reduce Amazon-held stock, FBM sales reduce
    // local stock (we ship those). Only when we resolved a specific variant.
    if (match?.id) {
      if (fba) await db.execute(sql`update variants set amazon_stock = greatest(0, amazon_stock - ${qty}), updated_at = now() where id = ${match.id}`);
      else await db.execute(sql`update variants set stock = greatest(0, stock - ${qty}), updated_at = now() where id = ${match.id}`);
    }
  }
  return { id: order!.id, orderNumber: p.orderNumber, items: p.items.length, isAmazonOrder: true };
}
