import "../migrate/env";
import { db, schema, eq, and, sql } from "../src/index";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Crawl a vendor collection/category page into the vendor product database.
 * Reads the collection for product links, then visits each product page
 * (RATE-LIMITED to avoid hammering the vendor) and uses Claude to normalize its
 * sizes, prices, seeds-per-ounce, and in/out-of-stock into vendor_offerings.
 * De-dupes on (vendor, variety, pack), so re-running refreshes prices/stock.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/crawl-vendor-collection.ts \
 *     "True Leaf Market" "https://trueleafmarket.com/collections/garden-peppers-seed" pepper [delayMs] [maxPages]
 *
 * Requires ANTHROPIC_API_KEY and DATABASE_URL.
 */

// Per-request timeout + retries so a single slow/stuck API call fails fast and
// the crawl moves on (a hung request once stalled a whole crawl for 10+ minutes).
const client = new Anthropic({ timeout: 90000, maxRetries: 3 });
const MODEL = "claude-opus-4-8";
const UA = "Mozilla/5.0 (compatible; WaylandFarmsSourcing/1.0; +https://waylandfarms.com)";

const SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    offerings: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          variety: { type: "string" }, packLabel: { type: "string" }, seedCount: { type: "string" },
          weightGrams: { type: "string" }, seedsPerGram: { type: "string" }, price: { type: "string" },
          treated: { type: "boolean" }, organic: { type: "boolean" }, inStock: { type: "boolean" }, note: { type: "string" },
        },
        required: ["variety", "packLabel", "seedCount", "weightGrams", "seedsPerGram", "price", "treated", "organic", "inStock", "note"],
      },
    },
  },
  required: ["offerings"],
} as const;

const SYSTEM = `You read ONE vendor seed product page and extract EVERY purchasable size for that variety, the packet AND any bulk sizes. Facts only from the page; never invent a price, count, or weight.
- variety: the product's variety name (no vendor name, no size).
- packLabel: each size exactly as listed ("Packet", "Packet 25 seeds", "1 oz", "1/4 lb", "Bulk 250 seeds", "Bulk 1,000 seeds").
- seedCount: digits only if the size's seed count is stated (e.g. "Bulk 250 seeds" -> 250, "Packet 25 seeds" -> 25), else "".
- weightGrams: weight in grams if the size is by weight (1 oz = 28.35 g, 1 lb = 453.6 g), else "".
- seedsPerGram: if the page states seeds per ounce or per gram, convert to per gram (per oz / 28.35), applies to all sizes, else "".
- price: USD price for that size, digits and decimal only, else "". If the page shows a PRICE RANGE like "$4.25 to $22.58" spanning the sizes instead of a per-size price, assign the LOW price to the smallest size and the HIGH price to the largest size; leave any in-between sizes' price "".
- treated: true only if explicitly treated. organic: true only if stated organic.
- inStock: true if that size is available, false if sold out / unavailable.
- note: short flag if uncertain, else "". Never use em-dashes.`;

function htmlToText(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 30000); // wide enough to include a full size/variant list
}
/** Route a URL through the scraping proxy (for bot-blocked vendors), if configured. */
function proxied(url: string): string {
  const tpl = process.env.SCRAPER_PROXY_TEMPLATE;
  return tpl ? tpl.replace("{url}", encodeURIComponent(url)) : url;
}
/** Fetch a page; on a block (403 / empty / tiny body), retry via the scraping proxy if set. */
async function get(url: string): Promise<string> {
  const once = async (u: string) => {
    // Hard timeout: some product pages hang the connection; without this a single
    // stuck fetch blocks the whole crawl indefinitely.
    try { const r = await fetch(u, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(30000) }); return { status: r.status, ok: r.ok, body: r.ok ? await r.text() : "" }; }
    catch { return { status: 0, ok: false, body: "" }; }
  };
  let res = await once(url);
  // Retry via the scraping proxy only on a genuine BLOCK (403 / 429 / 5xx / network
  // error / suspiciously tiny body / Cloudflare JS-challenge page), never on a 404.
  // Stale category links 404; proxying them wastes seconds and ~10 proxy credits each
  // for nothing.
  const blocked = res.status !== 404 && (!res.ok || res.body.length < 500 || CHALLENGE.test(res.body));
  if (blocked && process.env.SCRAPER_PROXY_TEMPLATE) res = await once(proxied(url));
  return res.body;
}
// A Cloudflare interstitial ("Verifying your connection...", Turnstile/JS challenge)
// returns HTTP 200 with a multi-KB body, so the size/status check below can't see it.
// Treat it as a block so we retry through the render proxy (which solves the challenge).
const CHALLENGE = /verifying your connection|just a moment\.\.\.|challenge-platform|cf-browser-verification|__cf_chl|checking if the site connection is secure|enable javascript and cookies to continue/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Parse a size string into seedCount + weightGrams. Handles human labels
 *  ("250 seeds", "1/4 lb") and WooCommerce taxonomy SLUGS where spaces and
 *  slashes became dashes ("packet-30-seeds", "1-2-oz" = 1/2 oz, "1-g-100-seeds",
 *  "1-2-g-150-250-seeds" = 1/2 g, 150-250 seeds). Seed-count ranges average. */
function parseSize(s: string): { seedCount: string; weightGrams: string } {
  const str = (() => { try { return decodeURIComponent(s); } catch { return s; } })();
  let seedCount = "", weightGrams = "";
  if (!/\s/.test(str) && str.includes("-")) {
    const sc = str.match(/(\d+)(?:-(\d+))?-seeds?\b/i);
    if (sc) seedCount = sc[2] ? String(Math.round((Number(sc[1]) + Number(sc[2])) / 2)) : sc[1];
    const w = str.match(/(\d+)(?:-(\d+))?-(g|oz|lb)\b/i);
    if (w) { const n = w[2] ? Number(w[1]) / Number(w[2]) : Number(w[1]); const u = w[3].toLowerCase(); weightGrams = String(u === "g" ? n : u === "oz" ? n * 28.35 : n * 453.6); }
  } else {
    const frac = (x: string) => (x.includes("/") ? (() => { const [a, b] = x.split("/").map(Number); return b ? a / b : NaN; })() : parseFloat(x));
    const sc = str.match(/([\d,]+)\s*seed/i); if (sc) seedCount = sc[1].replace(/,/g, "");
    const oz = str.match(/([\d.\/]+)\s*oz/i), lb = str.match(/([\d.\/]+)\s*lb/i), g = str.match(/([\d.]+)\s*g\b/i);
    if (oz) weightGrams = String(frac(oz[1]) * 28.35);
    else if (lb) weightGrams = String(frac(lb[1]) * 453.6);
    else if (g) weightGrams = String(parseFloat(g[1]));
  }
  return { seedCount, weightGrams };
}

/** WooCommerce variable products embed every size + price + stock in a JSON
 *  attribute. Parse it directly (accurate, no AI, no proxy). Returns null if the
 *  page isn't a WooCommerce variable product. */
function parseWooVariations(html: string): Record<string, string | boolean>[] | null {
  const dv = html.match(/data-product_variations=(['"])([\s\S]*?)\1/);
  if (!dv || !dv[2] || dv[2].trim() === "false") return null;
  let variations: { attributes?: Record<string, unknown>; display_price?: number; display_regular_price?: number; is_in_stock?: boolean }[];
  try {
    variations = JSON.parse(dv[2].replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
  } catch { return null; }
  if (!Array.isArray(variations) || !variations.length) return null;
  const title = (html.match(/<h1[^>]*product_title[^>]*>([^<]+)<\/h1>/i) || html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i) || [])[1] || "";
  // WooCommerce titles are the full variety name (sizes live in the variants), so
  // strip only a trailing pipe-delimited options segment. Never split on a dash: a
  // hyphen inside a name ("Chinese Five-Color") and an en-dash series separator
  // ("Cream of the Crop – Sunset Torch F1") are both part of the variety.
  const variety = title.replace(/\s*\|\s*[^|]*$/, "").trim() || title.trim();
  const out = variations.map((v) => {
    const attrs = Object.values(v.attributes || {}).map((x) => String(x));
    const size = attrs.find((a) => /seed|oz|lb|gram|\bg\b|\bpk\b|\d/i.test(a)) || "";
    const organic = attrs.some((a) => /organic/i.test(a));
    const { seedCount, weightGrams } = parseSize(size);
    return {
      variety, packLabel: size, seedCount, weightGrams, seedsPerGram: "",
      price: String(v.display_price ?? v.display_regular_price ?? ""),
      treated: false, organic, inStock: Boolean(v.is_in_stock), note: "",
    } as Record<string, string | boolean>;
  }).filter((o) => o.packLabel && o.price && o.price !== "undefined");

  // Per-product seeds/gram: some vendors (Adaptive) state both a weight and an
  // approximate seed count on one size ("1 g ~ 100 seeds"). Derive seeds/gram
  // from that pair and use it to fill the seed count on weight-only sizes, so
  // every size can normalize to cost per 1,000 seeds.
  const both = out.find((o) => parseFloat(String(o.weightGrams)) > 0 && parseInt(String(o.seedCount), 10) > 0);
  if (both) {
    const spg = parseInt(String(both.seedCount), 10) / parseFloat(String(both.weightGrams));
    for (const o of out) {
      o.seedsPerGram = String(Math.round(spg));
      const w = parseFloat(String(o.weightGrams));
      if (!(parseInt(String(o.seedCount), 10) > 0) && w > 0) o.seedCount = String(Math.round(w * spg));
    }
  }
  return out.length ? out : null;
}

/** Shopify stores expose /collections/<handle>/products.json: every product and
 *  variant (title, price, availability, sometimes weight) as clean JSON. We parse
 *  it directly, no AI and no per-product fetch. Shopify rate-limits this endpoint,
 *  so we back off on 429. Headless Shopify (e.g. True Leaf) returns nothing, so the
 *  caller falls through to the HTML crawl. */
async function paginateShopify(endpoint: string, delayMs: number): Promise<Record<string, unknown>[] | null> {
  const all: Record<string, unknown>[] = [];
  for (let page = 1; page <= 30; page++) {
    let body = "";
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        const r = await fetch(`${endpoint}?limit=250&page=${page}`, { headers: { "user-agent": UA, accept: "application/json" } });
        if (r.ok) { body = await r.text(); break; }
        if (r.status === 404) return all.length ? all : null;
      } catch { /* retry */ }
      await sleep(Math.min(45000, delayMs * (attempt + 2) * 1.5)); // escalating backoff on 429 / 5xx
    }
    let prods: Record<string, unknown>[] = [];
    try { prods = (JSON.parse(body).products ?? []) as Record<string, unknown>[]; } catch { break; }
    if (!prods.length) break;
    all.push(...prods);
    await sleep(delayMs);
  }
  return all.length ? all : null;
}
async function fetchShopifyProducts(collectionUrl: string, delayMs: number): Promise<Record<string, unknown>[] | null> {
  const m = collectionUrl.match(/^(https?:\/\/[^/]+)\/collections\/([^/?#]+)/i);
  if (!m) return null;
  return paginateShopify(`${m[1]}/collections/${m[2]}/products.json`, delayMs);
}
/** Keyword -> title matcher for store-wide feeds (pepper also matches chile/chili). */
function cropTitleMatcher(keyword: string): RegExp {
  if (keyword === "pepper") return /pepper|chil[ei]/i;
  if (keyword === "tomato") return /tomato/i;
  return new RegExp(keyword || ".", "i");
}

/** Map a Shopify product's variants to our offering rows. Seed-trade size codes:
 *  "100SD" = 100 seeds, "1M"/"5M"/"25M" = 1,000 / 5,000 / 25,000 seeds (M = mille). */
function shopifyOfferings(prod: Record<string, unknown>): Record<string, string | boolean>[] {
  const title = String(prod.title || "").trim();
  // Some stores (e.g. Sandia) sell single-variant products with the size baked
  // into the TITLE ("BULK Anaheim Pepper Seeds - 1 oz.") instead of as a variant
  // option. Pull that size out so weight-based normalization works, and clean it
  // (and a leading "BULK") off the variety name.
  const titleSize = (title.match(/(\d+(?:\.\d+)?|\d+\/\d+)\s*(lb|oz|grams?|g)\b\.?/i) || [])[0];
  const variety = title
    .replace(/^\s*bulk\b[\s:-]*/i, "")                                   // leading "BULK"
    .replace(/[-–—]?\s*(\d+(?:\.\d+)?|\d+\/\d+)\s*(lb|oz|grams?|g)\b\.?/ig, "") // size tokens anywhere
    .replace(/\s+seeds?\b/ig, " ")                                       // the word "seeds"
    .replace(/\s*[-–—]\s*$/,"").replace(/\s+/g, " ").trim() || title;
  const tags = Array.isArray(prod.tags) ? (prod.tags as string[]).join(" ") : String(prod.tags || "");
  const hay = `${title} ${tags}`;
  const organic = /organic/i.test(hay);
  // Treatment/coating is often a VARIANT option (e.g. Harris "1/4 lb / TREATED",
  // "FILM COATED / FARMORE"), so judge it per variant including the size label.
  const isTreated = (txt: string) => (/\btreated\b/i.test(txt) || /\b(film ?coat|coated|farmore|pelleted|thiram|fungicide|cruiser|maxim|apron|poncho|gaucho|nemax|intego)\b/i.test(txt)) && !/untreated/i.test(txt);
  const frac = (s: string) => (s.includes("/") ? (() => { const [a, b] = s.split("/").map(Number); return b ? a / b : NaN; })() : parseFloat(s));
  const variants = (prod.variants as Record<string, unknown>[] | undefined) ?? [];
  return variants.map((v) => {
    const label = String(v.title || "").trim();
    const packLabel = label === "Default Title" || !label ? (titleSize ? titleSize.replace(/\.$/, "").trim() : "Each") : label;
    const treated = isTreated(`${hay} ${packLabel}`);
    let seedCount = "", weightGrams = "";
    const sd = packLabel.match(/([\d,]+)\s*SD\b/i);
    const thou = packLabel.match(/([\d.]+)\s*M\b/i);
    if (sd) seedCount = sd[1].replace(/,/g, "");
    else if (thou) seedCount = String(Math.round(parseFloat(thou[1]) * 1000));
    // Count labels incl. "100+ Seeds", "1000 Pcs", "50 ct".
    else { const s2 = packLabel.match(/([\d,]+)\s*\+?\s*(?:seeds?|pcs?|ct|count)\b/i); if (s2) seedCount = s2[1].replace(/,/g, ""); }
    const oz = packLabel.match(/([\d.\/]+)\s*oz/i), lb = packLabel.match(/([\d.\/]+)\s*lb/i), g = packLabel.match(/([\d.]+)\s*g\b/i);
    if (oz) weightGrams = String(frac(oz[1]) * 28.35);
    else if (lb) weightGrams = String(frac(lb[1]) * 453.6);
    else if (g) weightGrams = String(parseFloat(g[1]));
    // NOTE: deliberately NOT falling back to Shopify's variant.grams here, that is
    // the SHIPPING weight (packaging), not seed weight, and wrecks normalization.
    return {
      variety, packLabel, seedCount, weightGrams, seedsPerGram: "",
      price: String(v.price ?? ""), treated, organic, inStock: Boolean(v.available), note: "",
    } as Record<string, string | boolean>;
  }).filter((o) => parseFloat(String(o.price)) > 0);
}

/** Upsert one normalized offering, de-duped on (vendor, variety, pack). Returns
 *  what happened so the caller can tally. Shared by the HTML and Shopify paths. */
async function saveOffering(vendorId: string, crop: string, url: string, o: Record<string, string | boolean>): Promise<"added" | "updated" | "skipped"> {
  const variety = String(o.variety || "").trim();
  const packLabel = String(o.packLabel || "").trim();
  const priceCents = Math.round((parseFloat(String(o.price)) || 0) * 100);
  if (!variety || !packLabel || priceCents <= 0) return "skipped";
  const existing = await db.query.vendorOfferings.findFirst({
    where: and(eq(schema.vendorOfferings.vendorId, vendorId), eq(schema.vendorOfferings.variety, variety), eq(schema.vendorOfferings.packLabel, packLabel)),
    columns: { id: true },
  });
  const seedCount = parseInt(String(o.seedCount).replace(/[^0-9]/g, ""), 10);
  const weightGrams = parseFloat(String(o.weightGrams));
  const seedsPerGram = parseFloat(String(o.seedsPerGram));
  const row = {
    vendorId, variety, crop: crop || null, url, packLabel,
    seedCount: Number.isFinite(seedCount) && seedCount > 0 ? seedCount : null,
    weightGrams: Number.isFinite(weightGrams) && weightGrams > 0 ? weightGrams : null,
    seedsPerGram: Number.isFinite(seedsPerGram) && seedsPerGram > 0 ? seedsPerGram : null,
    priceCents, untreated: !o.treated, organic: Boolean(o.organic), inStock: Boolean(o.inStock), lastCheckedAt: new Date(),
  };
  if (existing) {
    await db.update(schema.vendorOfferings).set({ priceCents, inStock: row.inStock, updatedAt: new Date(), lastCheckedAt: new Date() }).where(eq(schema.vendorOfferings.id, existing.id));
    return "updated";
  }
  await db.insert(schema.vendorOfferings).values(row);
  return "added";
}

/** Parse a size label ("500 seeds", "4M", "3 oz", "1/4 lb") into seedCount +
 *  weightGrams strings. M = mille (thousand seeds). */
function sizeFields(label: string): { seedCount: string; weightGrams: string } {
  const frac = (s: string) => (s.includes("/") ? (() => { const [a, b] = s.split("/").map(Number); return b ? a / b : NaN; })() : parseFloat(s));
  let seedCount = "", weightGrams = "";
  const sd = label.match(/([\d,]+)\s*seed/i);
  const thou = label.match(/\b([\d.]+)\s*M\b/);
  if (sd) seedCount = sd[1].replace(/,/g, "");
  else if (thou) seedCount = String(Math.round(parseFloat(thou[1]) * 1000));
  const oz = label.match(/([\d.\/]+)\s*oz/i), lb = label.match(/([\d.\/]+)\s*lb/i), g = label.match(/([\d.]+)\s*g\b/i);
  if (oz) weightGrams = String(frac(oz[1]) * 28.35);
  else if (lb) weightGrams = String(frac(lb[1]) * 453.6);
  else if (g) weightGrams = String(parseFloat(g[1]));
  return { seedCount, weightGrams };
}

/** Magento configurable products embed every size option + per-size price in a
 *  "spConfig" JSON blob (inside a script tag, so htmlToText drops it and the AI
 *  never sees it). Parse it directly: each size option maps to a product id whose
 *  price lives in optionPrices. Returns null if the page has no spConfig. */
function parseMagentoSpConfig(html: string): Record<string, string | boolean>[] | null {
  const idx = html.indexOf('"spConfig"');
  if (idx < 0) return null;
  const start = html.indexOf("{", idx);
  if (start < 0) return null;
  let depth = 0, end = -1;
  for (let i = start; i < html.length; i++) { const c = html[i]; if (c === "{") depth++; else if (c === "}") { depth--; if (depth === 0) { end = i; break; } } }
  if (end < 0) return null;
  let cfg: { attributes?: Record<string, { options?: { label?: string; products?: string[] }[] }>; optionPrices?: Record<string, { finalPrice?: { amount?: number } }> };
  try { cfg = JSON.parse(html.slice(start, end + 1)); } catch { return null; }
  const optionPrices = cfg.optionPrices || {};
  const decode = (s: string) => s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'");
  const rawTitle = (html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i) || html.match(/<h1[^>]*>([^<]+)<\/h1>/i) || [])[1] || "";
  const title = decode(rawTitle);
  const variety = title.replace(/\s*[|].*$/, "").replace(/\bnon-?gmo\b/ig, "").replace(/\borganic\b/ig, "").replace(/\s+/g, " ").trim() || title.trim();
  // Organic if the title says so, or the canonical URL slug does (High Mowing is
  // all certified-organic; its og:title drops the word but the slug keeps it).
  const canonical = (html.match(/rel=["']canonical["'][^>]*href=["']([^"']+)["']/i) || html.match(/property=["']og:url["'][^>]*content=["']([^"']+)["']/i) || [])[1] || "";
  const organic = /organic/i.test(title) || /organic/i.test(canonical);
  const out: Record<string, string | boolean>[] = [];
  for (const a of Object.values(cfg.attributes || {})) {
    for (const opt of a.options || []) {
      const label = decode(String(opt.label || "")).trim();
      for (const pid of opt.products || []) {
        const amount = optionPrices[pid]?.finalPrice?.amount;
        if (!label || amount == null) continue;
        const { seedCount, weightGrams } = sizeFields(label);
        out.push({ variety, packLabel: label, seedCount, weightGrams, seedsPerGram: "", price: String(amount), treated: false, organic, inStock: true, note: "" });
      }
    }
  }
  return out.length ? out : null;
}

async function extract(vendorName: string, crop: string, pageText: string) {
  const resp = await client.messages.create({
    model: MODEL, max_tokens: 3000, thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM }],
    messages: [{ role: "user", content: `Vendor: ${vendorName}\nCrop: ${crop}\n\nPage:\n${pageText}` }],
  });
  const b = resp.content.find((x) => x.type === "text");
  if (!b || b.type !== "text") return [];
  return (JSON.parse(b.text).offerings ?? []) as Record<string, string | boolean>[];
}

async function main() {
  const [vendorName, collectionUrl, crop = "", delayStr, maxStr, skipStr] = process.argv.slice(2);
  if (!vendorName || !collectionUrl) throw new Error('Usage: "Vendor Name" <collectionUrl> <crop> [delayMs] [maxPages] [skip]');
  const delayMs = Number(delayStr) || 2000;
  const maxPages = Number(maxStr) || 10;
  const skipExisting = (skipStr ?? "").toLowerCase() === "skip"; // only fetch products we don't already have (cleanup re-crawl)
  const keyword = (crop || "").toLowerCase();

  const vendor = await db.query.vendors.findFirst({ where: eq(schema.vendors.name, vendorName), columns: { id: true } });
  if (!vendor) throw new Error(`Vendor not found: ${vendorName}`);

  // Direct product mode: a /products/ URL (or comma-separated list of them) re-crawls
  // just those pages and skips collection discovery. Lets us backfill specific products.
  const directList = collectionUrl.includes("/products/")
    ? collectionUrl.split(",").map((u) => { try { return new URL(u.trim()).pathname; } catch { return ""; } }).filter(Boolean)
    : null;
  const firstUrl = collectionUrl.split(",")[0]!.trim();
  const origin = new URL(firstUrl).origin;
  const collectionPath = new URL(firstUrl).pathname.toLowerCase();
  // Non-product paths (nav, categories, account, blog, etc.) to exclude.
  const STOP = /\/(vegetables|fruit|flower|herb|collections?|categor|cart|account|wishlist|login|register|sign|blog|articles?|news|pages?|search|gift|events?|location|request|rewards?|policies|about|contact|catalog|scs)\b/i;
  // Product links: contain the crop keyword, not a nav/category path, shallow path (works
  // for Shopify /products/x-pepper and root-level /x-pepper alike).
  const toPath = (h: string) => { try { return new URL(h, origin).pathname.toLowerCase(); } catch { return ""; } };
  if (!directList) {
  // Store-wide Shopify feed: for vendors with no per-crop collection (e.g. Organic
  // India), pass the root /products.json and we keep only titles matching the crop.
  if (/\/products\.json(\?|$)/i.test(collectionUrl)) {
    const prods = await paginateShopify(collectionUrl.replace(/\?.*$/, ""), delayMs);
    if (prods && prods.length) {
      const kw = cropTitleMatcher(keyword);
      const sel = prods.filter((p) => kw.test(String(p.title || "")));
      console.log(`Found ${sel.length} ${crop} products in ${vendorName} (store-wide products.json, ${prods.length} total). Importing...`);
      let added = 0, skipped = 0;
      for (const p of sel) {
        const url = `${origin}/products/${String(p.handle || "")}`;
        for (const o of shopifyOfferings(p)) { const s = await saveOffering(vendor.id, crop, url, o); if (s === "added") added++; else if (s === "skipped") skipped++; }
      }
      console.log(`\nDone. ${added} new offerings added, ${skipped} skipped (no price).`);
      return;
    }
    console.log("Store-wide products.json returned nothing.");
    return;
  }

  // Shopify fast path: pull the collection's products.json (clean structured
  // variants, no AI, no per-product fetch). Headless Shopify returns nothing, so
  // we fall through to the HTML crawl below.
  if (/\/collections\//i.test(collectionUrl)) {
    const prods = await fetchShopifyProducts(collectionUrl, delayMs);
    if (prods && prods.length) {
      console.log(`Found ${prods.length} ${crop} products in ${vendorName} (Shopify products.json). Importing...`);
      let added = 0, skipped = 0;
      for (const p of prods) {
        const url = `${origin}/products/${String(p.handle || "")}`;
        const offs = shopifyOfferings(p);
        for (const o of offs) { const s = await saveOffering(vendor.id, crop, url, o); if (s === "added") added++; else if (s === "skipped") skipped++; }
      }
      console.log(`\nDone. ${added} new offerings added, ${skipped} skipped (no price).`);
      return;
    }
    console.log("No products.json (headless Shopify); falling back to HTML crawl.");
  }

  const paths = new Set<string>();
  if (/\.xml(\?|$)/i.test(collectionUrl)) {
    // Sitemap mode: for JS-rendered catalogs (e.g. Magento + Klevu at High Mowing)
    // the category grid loads client-side, so the category HTML only lists a
    // handful of products. The XML sitemap lists every product URL; keep the
    // root-level base product pages ending in -<crop>.html (drops per-size SKU
    // URLs like -m001.html and deeper category pages), then crawl each with AI.
    const sm = await get(collectionUrl);
    const re = new RegExp(`-${keyword}\\.html$`, "i");
    [...sm.matchAll(/<loc>([^<]+)<\/loc>/gi)].map((m) => toPath(m[1]))
      .filter((p) => p && p.split("/").filter(Boolean).length === 1 && re.test(p))
      .forEach((p) => paths.add(p));
  } else {
  // Detect the vendor's platform from the first page: each needs a different
  // product-link + pagination style.
  const firstHtml = await get(collectionUrl);
  const woo = /woocommerce-loop-product__link/i.test(firstHtml); // WooCommerce
  const demandware = !woo && /class=["'][^"']*product-tile\b/i.test(firstHtml); // Salesforce Commerce Cloud (Johnny's)
  const bigcommerce = !woo && !demandware && /\/s-[a-z0-9]{5,}\//i.test(firstHtml); // BigCommerce Stencil (Holmes)
  const BC_NAV = /\/(cart|account|login|sign|catalog|sale|about|contact|information|shipping|privacy|policy|policies|terms|blog|news|search|wishlist|compare|brands?|gift)/i;

  if (demandware) {
    // Demandware: products live at deep paths UNDER the category, ending in
    // "-<id>.html" (too deep for the shallow filter, so match on the category
    // path + id). ?sz=N returns the whole category in one request, no paging.
    const bigUrl = `${collectionUrl}${collectionUrl.includes("?") ? "&" : "?"}sz=500`;
    const html = (await get(bigUrl)) || firstHtml;
    const esc = collectionPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const prodRe = new RegExp(`${esc}[a-z0-9/_-]+-\\d+[a-z]?\\.html`, "gi");
    (html.match(prodRe) || []).forEach((p) => paths.add(p.toLowerCase()));
  } else {
    for (let page = 1; page <= maxPages; page++) {
      const pageUrl = page === 1 ? collectionUrl
        : woo ? `${collectionUrl.replace(/\/?$/, "/")}page/${page}/`
        : `${collectionUrl}${collectionUrl.includes("?") ? "&" : "?"}page=${page}`;
      const html = page === 1 ? firstHtml : await get(pageUrl);
      if (!html) break;
      let found: string[];
      if (woo) {
        // WooCommerce: product links carry the loop-product class (slug may not contain the crop word).
        found = (html.match(/<a\b[^>]*woocommerce-loop-product__link[^>]*>/gi) || [])
          .map((a) => (a.match(/href=["']([^"']+)["']/) || [])[1] || "")
          .map(toPath).filter(Boolean);
      } else if (bigcommerce) {
        // BigCommerce: products are root-level one-segment slugs; each product
        // card links twice (image + title), so keep slugs that appear 2+ times,
        // carry the crop word, and aren't nav. Excludes category/listing pages.
        const cand = (html.match(/href=["']([^"']+)["']/gi) || []).map((m) => m.replace(/href=["']|["']/gi, "")).map(toPath)
          .filter((p) => p && p.includes(keyword) && p.split("/").filter(Boolean).length === 1 && !BC_NAV.test(p));
        const freq = new Map<string, number>();
        cand.forEach((p) => freq.set(p, (freq.get(p) || 0) + 1));
        found = [...freq.entries()].filter(([, c]) => c >= 2).map(([p]) => p);
      } else {
        // Shopify / SuiteCommerce: shallow product paths, not a nav/category path.
        // Normally a product slug must contain the crop keyword, but for a DEDICATED
        // collection (the crop word is in the collection path, e.g. a herb or flower
        // collection where slugs are variety names) take every product in it.
        // In a dedicated collection, accept every product (slug need not carry the
        // crop word), but still require it to be an actual product path (/products/x
        // for Shopify) so nav/junk like "/" or "/.well-known/..." is excluded.
        const dedicated = !!keyword && collectionPath.includes(keyword);
        found = (html.match(/href=["']([^"']+)["']/gi) || []).map((m) => m.replace(/href=["']|["']/gi, ""))
          .map(toPath)
          // Shopify sometimes nests the product under the collection
          // (/collections/x/products/y); normalize to the canonical /products/y.
          .map((p) => { const m = p.match(/\/products\/[a-z0-9_-]+/i); return m ? m[0] : p; })
          .filter((p) => p && (!keyword || p.includes(keyword) || (dedicated && p.includes("/products/"))) && !STOP.test(p) && p !== collectionPath && p.split("/").filter(Boolean).length <= 2 && !/gift-card/.test(p));
      }
      const before = paths.size;
      found.forEach((p) => paths.add(p));
      if (page > 1) await sleep(delayMs);
      if (paths.size === before) break; // no new products: last page
    }
  }
  }
  } // end collection-discovery (skipped in direct product mode)
  const list = directList ?? [...paths];
  console.log(`${directList ? "Re-crawling" : "Found"} ${list.length} ${directList ? "product page(s)" : crop + " products"} in ${vendorName}. Crawling (rate-limited ${delayMs}ms)...`);

  let added = 0, skipped = 0, failed = 0, skippedExisting = 0;
  for (const path of list) {
    const productUrl = origin + path;
    if (skipExisting) {
      const ex = await db.query.vendorOfferings.findFirst({ where: and(eq(schema.vendorOfferings.vendorId, vendor.id), eq(schema.vendorOfferings.url, productUrl)), columns: { id: true } });
      if (ex) { skippedExisting++; continue; } // already captured, don't re-fetch
    }
    const html = await get(productUrl);
    if (html.length < 500) { failed++; await sleep(delayMs); continue; }
    try {
      // Structured-data fast paths (WooCommerce, Magento) parse every size + price
      // from embedded JSON with no AI; fall back to Claude for everything else.
      const offs = parseWooVariations(html) ?? parseMagentoSpConfig(html) ?? await extract(vendorName, crop, htmlToText(html));
      for (const o of offs) {
        const s = await saveOffering(vendor.id, crop, productUrl, o);
        if (s === "added") added++; else if (s === "skipped") skipped++;
      }
      console.log(`  ${path}: ${offs.length} sizes`);
    } catch (e) { failed++; console.log(`  ${path}: FAILED ${(e as Error).message.slice(0, 60)}`); }
    await sleep(delayMs);
  }
  console.log(`\nDone. ${added} new offerings added, ${skippedExisting} products already had data (skipped), ${skipped} skipped (no price), ${failed} pages failed.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
