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

const client = new Anthropic();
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
    try { const r = await fetch(u, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow" }); return { ok: r.ok, body: r.ok ? await r.text() : "" }; }
    catch { return { ok: false, body: "" }; }
  };
  let res = await once(url);
  if ((!res.ok || res.body.length < 500) && process.env.SCRAPER_PROXY_TEMPLATE) res = await once(proxied(url));
  return res.body;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

  const origin = new URL(collectionUrl).origin;
  const collectionPath = new URL(collectionUrl).pathname.toLowerCase();
  // Non-product paths (nav, categories, account, blog, etc.) to exclude.
  const STOP = /\/(vegetables|fruit|flower|herb|collections?|categor|cart|account|wishlist|login|register|sign|blog|articles?|news|pages?|search|gift|events?|location|request|rewards?|policies|about|contact|catalog|scs)\b/i;
  // Product links: contain the crop keyword, not a nav/category path, shallow path (works
  // for Shopify /products/x-pepper and root-level /x-pepper alike).
  const paths = new Set<string>();
  for (let page = 1; page <= maxPages; page++) {
    const html = await get(`${collectionUrl}${collectionUrl.includes("?") ? "&" : "?"}page=${page}`);
    if (!html) break;
    const hrefs = (html.match(/href=["']([^"']+)["']/gi) || []).map((m) => m.replace(/href=["']|["']/gi, ""));
    const found = hrefs
      .map((h) => { try { return new URL(h, origin).pathname.toLowerCase(); } catch { return ""; } })
      .filter((p) => p && (!keyword || p.includes(keyword)) && !STOP.test(p) && p !== collectionPath && p.split("/").filter(Boolean).length <= 2 && !/gift-card/.test(p));
    const before = paths.size;
    found.forEach((p) => paths.add(p));
    await sleep(delayMs);
    if (paths.size === before) break; // no new products: last page (or vendor ignores ?page)
  }
  const list = [...paths];
  console.log(`Found ${list.length} ${crop} products in ${vendorName}. Crawling (rate-limited ${delayMs}ms)...`);

  let added = 0, skipped = 0, failed = 0, skippedExisting = 0;
  for (const path of list) {
    const productUrl = origin + path;
    if (skipExisting) {
      const ex = await db.query.vendorOfferings.findFirst({ where: and(eq(schema.vendorOfferings.vendorId, vendor.id), eq(schema.vendorOfferings.url, productUrl)), columns: { id: true } });
      if (ex) { skippedExisting++; continue; } // already captured, don't re-fetch
    }
    const text = htmlToText(await get(productUrl));
    if (text.length < 200) { failed++; await sleep(delayMs); continue; }
    try {
      const offs = await extract(vendorName, crop, text);
      for (const o of offs) {
        const variety = String(o.variety || "").trim();
        const packLabel = String(o.packLabel || "").trim();
        const priceCents = Math.round((parseFloat(String(o.price)) || 0) * 100);
        if (!variety || !packLabel || priceCents <= 0) { skipped++; continue; }
        const existing = await db.query.vendorOfferings.findFirst({
          where: and(eq(schema.vendorOfferings.vendorId, vendor.id), eq(schema.vendorOfferings.variety, variety), eq(schema.vendorOfferings.packLabel, packLabel)),
          columns: { id: true },
        });
        const seedCount = parseInt(String(o.seedCount).replace(/[^0-9]/g, ""), 10);
        const weightGrams = parseFloat(String(o.weightGrams));
        const seedsPerGram = parseFloat(String(o.seedsPerGram));
        const row = {
          vendorId: vendor.id, variety, crop: crop || null, url: productUrl, packLabel,
          seedCount: Number.isFinite(seedCount) && seedCount > 0 ? seedCount : null,
          weightGrams: Number.isFinite(weightGrams) && weightGrams > 0 ? weightGrams : null,
          seedsPerGram: Number.isFinite(seedsPerGram) && seedsPerGram > 0 ? seedsPerGram : null,
          priceCents, untreated: !o.treated, organic: Boolean(o.organic), inStock: Boolean(o.inStock), lastCheckedAt: new Date(),
        };
        if (existing) {
          await db.update(schema.vendorOfferings).set({ priceCents, inStock: row.inStock, updatedAt: new Date(), lastCheckedAt: new Date() }).where(eq(schema.vendorOfferings.id, existing.id));
        } else {
          await db.insert(schema.vendorOfferings).values(row); added++;
        }
      }
      console.log(`  ${path}: ${offs.length} sizes`);
    } catch (e) { failed++; console.log(`  ${path}: FAILED ${(e as Error).message.slice(0, 60)}`); }
    await sleep(delayMs);
  }
  console.log(`\nDone. ${added} new offerings added, ${skippedExisting} products already had data (skipped), ${skipped} skipped (no price), ${failed} pages failed.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
