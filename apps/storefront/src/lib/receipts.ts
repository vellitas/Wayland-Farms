import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { db, sql, schema } from "@wayland/db";
import { SCHEDULE_F_CATEGORIES, type ScheduleFCategory } from "./schedule-f";

/**
 * Turn a forwarded purchase receipt (email text/HTML + PDF/image attachments) into
 * a DRAFT purchase order the owner reviews in admin. Claude extracts the vendor,
 * date, line items, money, and a Schedule F category per line; we match each line
 * to a catalog product when we're confident, and leave the rest for the reviewer.
 *
 * Nothing here auto-touches stock or the books: a draft only becomes real (and only
 * then affects inventory / tax totals) once the owner approves it.
 */

const client = new Anthropic(); // reads ANTHROPIC_API_KEY
const MODEL = "claude-opus-4-8";

export type ParsedItem = {
  description: string;
  quantity: number;
  packLabel: string;
  seedCount: number;
  unitPriceCents: number;
  category: ScheduleFCategory;
};
export type ParsedReceipt = {
  isReceipt: boolean;
  docType: "invoice" | "packing_slip" | "other";
  vendor: string;
  reference: string;
  date: string; // yyyy-mm-dd or ""
  items: ParsedItem[];
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
};

const SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    isReceipt: { type: "boolean" },
    docType: { type: "string", enum: ["invoice", "packing_slip", "other"] },
    vendor: { type: "string" },
    reference: { type: "string" },
    date: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          description: { type: "string" },
          quantity: { type: "integer" },
          packLabel: { type: "string" },
          seedCount: { type: "integer" },
          unitPriceCents: { type: "integer" },
          category: { type: "string", enum: SCHEDULE_F_CATEGORIES as unknown as string[] },
        },
        required: ["description", "quantity", "packLabel", "seedCount", "unitPriceCents", "category"],
      },
    },
    subtotalCents: { type: "integer" },
    shippingCents: { type: "integer" },
    taxCents: { type: "integer" },
    totalCents: { type: "integer" },
  },
  required: ["isReceipt", "docType", "vendor", "reference", "date", "items", "subtotalCents", "shippingCents", "taxCents", "totalCents"],
} as const;

const SYSTEM = `You read ONE forwarded purchase document from a vendor and extract it as structured data. It may be an order confirmation or invoice (shows prices), OR a packing slip / packing list that ships inside the box (shows the items and quantities shipped but NO prices). Facts only from the document; never invent a price, quantity, or date.
- docType: classify the document.
  * "invoice" = shows prices or charges for what was bought (order confirmation, invoice, receipt, or a shipping charge).
  * "packing_slip" = lists the items and quantities shipped but shows NO per-line prices and no money total (a packing list that comes in the box). Still extract every line with its quantity; leave unitPriceCents 0.
  * "other" = neither (newsletter, marketing, a shipping-only notification with no items). Return empty items.
- vendor: the seller's business name (e.g. "Osborne Seed", "True Leaf Market", "EasyPost", "Staples").
- reference: the order/confirmation/invoice number if shown, else "".
- date: the order or invoice date as YYYY-MM-DD if shown, else "".
- items: one entry per purchased line.
  - description: the item as listed (variety + form), no vendor name.
  - quantity: number of units/packs bought (integer, default 1).
  - packLabel: the size/pack exactly as listed ("100SD", "1 oz", "1M", "0.25 oz", "ream"), else "".
  - seedCount: seeds in ONE pack if stated or obvious from the label (100SD->100, 1M->1000), else 0.
  - unitPriceCents: price of ONE unit in integer cents (line total / quantity).
  - category: the best Schedule F bucket for this line:
    * resale_items = seed or goods bought to repackage and resell (the default for seed from a seed vendor).
    * freight = postage/shipping labels, EasyPost/USPS/UPS/FedEx charges.
    * supplies = packaging, labels, envelopes, office supplies, printer ink.
    * seeds_plants, chemicals, fertilizers, repairs, storage, utilities, rent_lease, insurance, taxes_licenses, car_truck, fuel, other = use when clearly applicable.
- subtotalCents, shippingCents, taxCents, totalCents: integer cents. If a value is not shown, use 0.
- isReceipt: true only when docType is "invoice" (a priced purchase). false for a packing_slip or other.
Never use em-dashes.`;

export function stripHtml(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 40000);
}

export type InboundEmail = {
  from?: string;
  subject?: string;
  text?: string;
  html?: string;
  attachments?: { filename?: string; contentType?: string; content: string }[]; // content = base64
};

export async function parseReceiptEmail(email: InboundEmail): Promise<ParsedReceipt> {
  const bodyText = (email.text && email.text.trim()) ? email.text : (email.html ? stripHtml(email.html) : "");
  const header = `From: ${email.from ?? ""}\nSubject: ${email.subject ?? ""}`;

  type Block = Anthropic.ContentBlockParam;
  const content: Block[] = [{ type: "text", text: `${header}\n\nEmail body:\n${bodyText || "(no text body; see attachment)"}` }];
  for (const a of email.attachments ?? []) {
    const ct = (a.contentType || "").toLowerCase();
    if (ct.includes("pdf")) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.content } });
    else if (/image\/(png|jpe?g|gif|webp)/.test(ct)) content.push({ type: "image", source: { type: "base64", media_type: ct as "image/png", data: a.content } });
  }

  const response = await client.messages.create({
    model: MODEL, max_tokens: 4096, thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM }],
    messages: [{ role: "user", content }],
  });
  const block = response.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("Parser returned no structured output.");
  const p = JSON.parse(block.text) as ParsedReceipt;
  return p;
}

// Conservative catalog match: normalize both names to a token set and accept only a
// strong overlap with a single best product (the owner reviews drafts, so a miss is
// fine but a wrong link is not). Returns null when unsure.
const normTokens = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(seeds?|organic|f1|hybrid|op|certified|untreated|the|a|of)\b/g, " ")
  .split(/\s+/).filter(Boolean);

async function matchProductId(description: string, products: { id: string; tokens: string[] }[]): Promise<string | null> {
  // Distinct tokens only: a name that repeats a word ("Carbon Tomato ... Tomato")
  // must not get credit twice, or it ties the real match and nothing links.
  const tset = new Set(normTokens(description));
  if (tset.size === 0) return null;
  let best: { id: string; score: number } | null = null;
  let tie = false;
  for (const p of products) {
    if (p.tokens.length === 0) continue;
    const inter = p.tokens.filter((x) => tset.has(x)).length;
    const score = inter / Math.max(tset.size, p.tokens.length); // Jaccard-ish on the larger set
    if (!best || score > best.score) { best = { id: p.id, score }; tie = false; }
    else if (score === best.score) tie = true;
  }
  return best && best.score >= 0.6 && !tie ? best.id : null;
}

export type IngestResult = {
  // draft = priced invoice saved for review; packing_slip_matched = slip attached to an
  // existing open PO ready to receive; packing_slip_unmatched = slip saved as a draft
  // because no open PO was found; duplicate_skipped = a re-forward of an order we already
  // captured, annotated on the existing PO instead of duplicated; ignored = not a purchase
  // document.
  kind: "draft" | "packing_slip_matched" | "packing_slip_unmatched" | "duplicate_skipped" | "ignored";
  id: string;
  vendorName: string;
  itemCount: number;
  totalCents: number;
  isReceipt: boolean;
  matchedReference?: string | null;
  matchedStatus?: string;
};

/** Create a DRAFT purchase order with its line items, returning the new PO id. */
async function createDraftPO(parsed: ParsedReceipt, email: InboundEmail, rawText: string, subtotal: number, note: string | null): Promise<string> {
  const prodRows = (await db.execute(sql`select id, name from products where enabled = true`)) as unknown as { id: string; name: string }[];
  const products = prodRows.map((p) => ({ id: p.id, tokens: [...new Set(normTokens(p.name))] }));

  const vendorRow = (await db.execute(sql`select id from vendors where name ilike ${parsed.vendor} limit 1`)) as unknown as { id: string }[];
  const vendorId = vendorRow[0]?.id ?? null;
  const placedAt = /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? new Date(parsed.date + "T12:00:00Z") : undefined;

  const [po] = await db.insert(schema.purchaseOrders).values({
    vendorId,
    vendorName: parsed.vendor || "(unknown vendor)",
    status: "draft",
    reference: parsed.reference || null,
    placedAt,
    totalCents: subtotal,
    shippingCents: parsed.shippingCents || 0,
    taxCents: parsed.taxCents || 0,
    source: "email",
    emailFrom: email.from ?? null,
    rawText: rawText || null,
    notes: note,
  }).returning({ id: schema.purchaseOrders.id });

  for (const it of parsed.items) {
    // Match every line against the catalog (the scorer is conservative, so a postage
    // or office line simply won't match). A matched catalog seed is, by definition,
    // bought for resale, so it books to resale_items (Sch F 1b) regardless of the
    // model's guess between resale_items and seeds_plants.
    const productId = await matchProductId(it.description, products);
    let category: ScheduleFCategory = SCHEDULE_F_CATEGORIES.includes(it.category) ? it.category : "other";
    if (productId && (category === "seeds_plants" || category === "other")) category = "resale_items";
    await db.insert(schema.purchaseOrderItems).values({
      purchaseOrderId: po!.id,
      productId,
      description: it.description.trim() || "(item)",
      packLabel: it.packLabel?.trim() || null,
      quantity: Math.max(1, it.quantity || 1),
      seedCount: it.seedCount > 0 ? it.seedCount : null,
      unitPriceCents: Math.max(0, it.unitPriceCents || 0),
      scheduleFCategory: category,
    });
  }
  return po!.id;
}

/**
 * Find a non-cancelled PO that this invoice is a re-forward of, so forwarding the same
 * order confirmation twice doesn't create a duplicate draft. Primary key is vendor +
 * reference (order numbers are unique per vendor); when a vendor omits a reference we
 * fall back to vendor + identical subtotal + same line count within a short window.
 */
async function findExistingInvoicePO(
  parsed: ParsedReceipt,
  subtotal: number,
): Promise<{ id: string; status: string; reference: string | null } | null> {
  const ref = (parsed.reference || "").trim();
  const vendor = parsed.vendor || "";
  if (ref && vendor) {
    const r = (await db.execute(sql`
      select id, status, reference from purchase_orders
      where reference = ${ref} and vendor_name ilike ${vendor}
        and status <> 'cancelled' and created_at > now() - interval '1 year'
      order by created_at asc limit 1`)) as unknown as { id: string; status: string; reference: string | null }[];
    return r[0] ?? null;
  }
  // No reference: only dedup on a confident vendor + exact subtotal + line-count match
  // inside a week, so a genuine re-order of different items is never swallowed.
  if (vendor && subtotal > 0) {
    const r = (await db.execute(sql`
      select id, status, reference from purchase_orders p
      where vendor_name ilike ${vendor} and total_cents = ${subtotal}
        and status <> 'cancelled' and created_at > now() - interval '7 days'
        and (select count(*) from purchase_order_items i where i.purchase_order_id = p.id) = ${parsed.items.length}
      order by created_at asc limit 1`)) as unknown as { id: string; status: string; reference: string | null }[];
    return r[0] ?? null;
  }
  return null;
}

const AMAZON_ORDER_RE = /\b\d{3}-\d{7}-\d{7}\b/;
/** An amazon.* sender (no-reply@amazon.ca, auto-confirm@amazon.com, seller notices). */
function isAmazonSender(from?: string): boolean {
  return /@(?:[a-z0-9.-]+\.)?amazon\.[a-z.]+/.test((from ?? "").toLowerCase());
}
/** The Amazon order-id pattern (xxx-xxxxxxx-xxxxxxx) in the reference, subject, or body. */
function hasAmazonOrderNumber(parsed: ParsedReceipt, email: InboundEmail): boolean {
  return AMAZON_ORDER_RE.test(parsed.reference ?? "") || AMAZON_ORDER_RE.test(`${email.subject ?? ""} ${email.text ?? ""}`);
}

/**
 * Ingest an inbound purchase document. A priced invoice becomes a DRAFT purchase
 * order. A packing slip (no prices) is the proof that an already-placed order arrived:
 * we match it to an open PO (by reference, else by vendor) and flag that PO for
 * receiving, instead of creating a duplicate priceless order.
 */
export async function ingestReceiptEmail(email: InboundEmail): Promise<IngestResult> {
  const parsed = await parseReceiptEmail(email);
  const rawText = (email.text && email.text.trim()) ? email.text.slice(0, 20000) : (email.html ? stripHtml(email.html).slice(0, 20000) : "");

  if (parsed.docType === "other" || parsed.items.length === 0) {
    return { kind: "ignored", id: "", vendorName: parsed.vendor, itemCount: 0, totalCents: 0, isReceipt: false };
  }

  // Guard: an Amazon SALES order (our own products listed under an Amazon order number,
  // from an amazon.* sender) is a customer sale, not a purchase. Belongs in the amazon@
  // sales pipeline; forwarded to receipts@ it would otherwise create a bogus PO. A real
  // Amazon supply purchase (envelopes, etc.) won't match our seed catalog, so it still
  // falls through to a normal draft PO below.
  if (isAmazonSender(email.from) && hasAmazonOrderNumber(parsed, email)) {
    const catRows = (await db.execute(sql`select id, name from products where enabled = true`)) as unknown as { id: string; name: string }[];
    const catalog = catRows.map((p) => ({ id: p.id, tokens: [...new Set(normTokens(p.name))] }));
    const ownHits = (await Promise.all(parsed.items.map((it) => matchProductId(it.description, catalog)))).filter(Boolean).length;
    if (ownHits === parsed.items.length) {
      return { kind: "ignored", id: "", vendorName: parsed.vendor, itemCount: 0, totalCents: 0, isReceipt: false };
    }
  }

  if (parsed.docType === "packing_slip") {
    let match: { id: string; status: string; reference: string | null } | null = null;
    if (parsed.reference) {
      const r = (await db.execute(sql`select id, status, reference from purchase_orders where reference = ${parsed.reference} and status in ('draft','on_order') order by created_at desc limit 1`)) as unknown as { id: string; status: string; reference: string | null }[];
      match = r[0] ?? null;
    }
    if (!match) {
      const r = (await db.execute(sql`select id, status, reference from purchase_orders where vendor_name ilike ${parsed.vendor} and status in ('draft','on_order') order by created_at desc limit 1`)) as unknown as { id: string; status: string; reference: string | null }[];
      match = r[0] ?? null;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const note = `Packing slip received ${stamp} via email${email.from ? ` (${email.from})` : ""}. Verify quantities and mark received.`;
    if (match) {
      await db.execute(sql`update purchase_orders set notes = trim(both E'\n' from coalesce(notes, '') || E'\n' || ${note}), updated_at = now() where id = ${match.id}`);
      return { kind: "packing_slip_matched", id: match.id, vendorName: parsed.vendor, itemCount: parsed.items.length, totalCents: 0, isReceipt: false, matchedReference: match.reference ?? parsed.reference, matchedStatus: match.status };
    }
    const id = await createDraftPO(parsed, email, rawText, 0, "Packing slip, no matching open purchase order found. Prices unknown; enter the invoice to complete.");
    return { kind: "packing_slip_unmatched", id, vendorName: parsed.vendor, itemCount: parsed.items.length, totalCents: 0, isReceipt: false };
  }

  // Priced invoice -> draft PO for review.
  const subtotal = parsed.subtotalCents || parsed.items.reduce((s, i) => s + Math.max(1, i.quantity) * Math.max(0, i.unitPriceCents), 0);
  const totalCents = subtotal + (parsed.shippingCents || 0) + (parsed.taxCents || 0);

  // Dedup guard: a re-forwarded order confirmation must not create a second draft.
  const existing = await findExistingInvoicePO(parsed, subtotal);
  if (existing) {
    const stamp = new Date().toISOString().slice(0, 10);
    const note = `Duplicate forward received ${stamp}${email.from ? ` (${email.from})` : ""}; ignored (already captured as this order).`;
    await db.execute(sql`update purchase_orders set notes = trim(both E'\n' from coalesce(notes, '') || E'\n' || ${note}), updated_at = now() where id = ${existing.id}`);
    return { kind: "duplicate_skipped", id: existing.id, vendorName: parsed.vendor, itemCount: parsed.items.length, totalCents, isReceipt: true, matchedReference: existing.reference ?? parsed.reference, matchedStatus: existing.status };
  }

  const id = await createDraftPO(parsed, email, rawText, subtotal, null);
  return { kind: "draft", id, vendorName: parsed.vendor, itemCount: parsed.items.length, totalCents, isReceipt: true };
}
