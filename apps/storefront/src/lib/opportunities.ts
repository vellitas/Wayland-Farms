import { db, sql } from "@wayland/db";
import { normalizeSeedCount, costPer1000Cents } from "./sourcing-math";

/**
 * Market opportunities = CHANNEL 3 only (overall Amazon market), kept entirely
 * separate from the restock buy plan (which uses our own Ecwid+Amazon sales). We
 * curate the noisy keyword export (drop bundles/kits and non-planting spice/snack/
 * gear), rank by 360-day search clicks, match each listing to our catalog, and show
 * our margin where we have the cost data. Goal: push popular, high-margin varieties
 * to fund the niche/biodiversity catalog.
 */

// Junk the Amazon export is full of: multi-variety bundles, and non-planting goods.
const BUNDLE = `variety pack|seed vault|survival|collection|assortment|assorted|\\mset of\\M|\\mkits?\\M|bundle|\\d+\\s*(varieties|packs|pack\\M|count|ct\\M)|pack of|\\mmix\\M|\\mvariety\\M`;
const NONSEED = `peppercorn|black pepper|ground pepper|whole pepper|popcorn|kernel|vanilla|tortilla|roti|\\mplanter|aerogarden|\\mpods?\\M|\\moils?\\M|grow light|fertiliz|greenhouse|\\mmats?\\M|snack|canister|foodservice|grocery|flavored|seasoning|\\mspice|dried|powder|ground\\M|tea bags?|\\mlabels?\\M|\\mmarkers?\\M|\\mstakes?\\M|\\mtags?\\M|trellis|\\mcage|gloves?|\\mtools?\\M`;

const PER_CATEGORY_CAP = 60; // keep the list actionable; we log the cap in the UI

const CAT_OF: Record<string, string> = {
  chile: "Pepper", chiles: "Pepper", pepper: "Pepper", peppers: "Pepper",
  tomato: "Tomato", tomatoes: "Tomato",
  herb: "Herb", herbs: "Herb",
  flower: "Flower", flowers: "Flower", sunflower: "Flower", sunflowers: "Flower", prairie: "Flower",
  corn: "Corn",
  bean: "Bean", beans: "Bean",
};

const STRIP = /\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|certified|untreated|treated|bulk|f1|hybrid|op|hot|sweet|the|a|an|and|for|planting|garden|non|gmo|heirloom|variety|pack|more|mix)\b/g;
const tokensOf = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(STRIP, " ")
    .split(/\s+/).filter((t) => t.length > 2);

export type Opportunity = {
  category: string;
  title: string;
  brand: string | null;
  asin: string;
  clicks: number;
  marketPriceCents: number | null;
  rating: number | null;
  bsr: number | null;
  carried: boolean;
  productSlug: string | null;
  productName: string | null;
  ourPriceCents: number | null;
  ourCostCents: number | null;   // best COGS per packet we can estimate
  marginPct: number | null;      // (price - cost) / price
  sourced: boolean;              // we have an untreated bulk source linked
  cappedNote?: never;
};

export type OpportunityResult = { items: Opportunity[]; totalCurated: number; capped: boolean };

export async function getMarketOpportunities(): Promise<OpportunityResult> {
  const market = (await db.execute(sql`
    select category, title, brand, asin, clicks_360, avg_price, rating, bsr
    from market_products
    where clicks_360 > 0 and title !~* ${BUNDLE} and title !~* ${NONSEED}
      and coalesce(brand, '') !~* 'pepper joe'
    order by clicks_360 desc`)) as unknown as {
    category: string; title: string; brand: string | null; asin: string;
    clicks_360: number; avg_price: string | null; rating: string | null; bsr: number | null;
  }[];

  // Our catalog: price, best cost (recorded COGS or cheapest linked untreated bulk),
  // packet size, and which market category each product belongs to.
  const prods = (await db.execute(sql`
    select p.id, p.name, p.slug,
      coalesce(p.price_from_cents, (select min(price_cents) from variants v where v.product_id = p.id)) price,
      (select min(cost_cents) from variants v where v.product_id = p.id and cost_cents is not null) cost_cents,
      coalesce((select max(seed_count) from variants v where v.product_id = p.id and seed_count is not null), 25) packet_seeds,
      coalesce(array_agg(distinct lower(c.name)) filter (where c.name is not null), '{}') cats
    from products p
    left join product_categories pc on pc.product_id = p.id
    left join categories c on c.id = pc.category_id
    where p.enabled = true and p.kind = 'seed'
    group by p.id`)) as unknown as {
    id: string; name: string; slug: string; price: number | null; cost_cents: number | null;
    packet_seeds: number; cats: string[];
  }[];

  // Cheapest untreated bulk cost/1000 per product, from linked offerings.
  const offs = (await db.execute(sql`
    select product_id, price_cents, seed_count, weight_grams, seeds_per_gram, crop
    from vendor_offerings where product_id is not null and untreated = true`)) as unknown as {
    product_id: string; price_cents: number; seed_count: number | null; weight_grams: number | null; seeds_per_gram: number | null; crop: string | null;
  }[];
  const bulkPer1000 = new Map<string, number>();
  for (const o of offs) {
    const seeds = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop });
    const c = costPer1000Cents(o.price_cents, seeds);
    if (c == null) continue;
    const cur = bulkPer1000.get(o.product_id);
    if (cur == null || c < cur) bulkPer1000.set(o.product_id, c);
  }

  // Index our products by market category with their variety tokens + economics.
  type P = { slug: string; name: string; price: number | null; costCents: number | null; sourced: boolean; tokens: string[] };
  const byCat = new Map<string, P[]>();
  for (const p of prods) {
    const marketCat = p.cats.map((c) => CAT_OF[c]).find(Boolean);
    if (!marketCat) continue;
    const per1000 = bulkPer1000.get(p.id);
    const bulkPacketCost = per1000 != null ? Math.round((per1000 / 1000) * p.packet_seeds) : null;
    const costCents = p.cost_cents ?? bulkPacketCost;
    const tokens = tokensOf(p.name);
    if (!tokens.length) continue;
    const entry: P = { slug: p.slug, name: p.name, price: p.price, costCents, sourced: per1000 != null, tokens };
    const arr = byCat.get(marketCat);
    if (arr) arr.push(entry); else byCat.set(marketCat, [entry]);
  }

  // Carried matches are collapsed to ONE row per our product (its most-clicked
  // listing); uncarried listings are shown per-listing, capped per category.
  const carriedByProduct = new Map<string, Opportunity>();
  const notCarried: Opportunity[] = [];
  const seenPerCat = new Map<string, number>();
  let capped = false;

  for (const m of market) {
    const hay = m.title.toLowerCase();
    let best: P | null = null;
    for (const p of byCat.get(m.category) ?? []) {
      if (p.tokens.every((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(hay))) {
        if (!best || p.tokens.length > best.tokens.length) best = p;
      }
    }
    const marketPriceCents = m.avg_price != null && m.avg_price !== "" ? Math.round(parseFloat(m.avg_price) * 100) : null;
    const rating = m.rating != null && m.rating !== "" ? parseFloat(m.rating) : null;
    if (best) {
      const ourPrice = best.price;
      const ourCost = best.costCents != null && best.costCents > 0 ? best.costCents : null;
      const marginPct = ourPrice && ourCost != null && ourPrice > 0 ? (ourPrice - ourCost) / ourPrice : null;
      const opp: Opportunity = {
        category: m.category, title: m.title, brand: m.brand, asin: m.asin, clicks: m.clicks_360,
        marketPriceCents, rating, bsr: m.bsr, carried: true, productSlug: best.slug, productName: best.name,
        ourPriceCents: ourPrice, ourCostCents: ourCost, marginPct, sourced: best.sourced,
      };
      const cur = carriedByProduct.get(best.slug);
      if (!cur || opp.clicks > cur.clicks) carriedByProduct.set(best.slug, opp);
    } else {
      const n = seenPerCat.get(m.category) ?? 0;
      if (n >= PER_CATEGORY_CAP) { capped = true; continue; }
      seenPerCat.set(m.category, n + 1);
      notCarried.push({
        category: m.category, title: m.title, brand: m.brand, asin: m.asin, clicks: m.clicks_360,
        marketPriceCents, rating, bsr: m.bsr, carried: false, productSlug: null, productName: null,
        ourPriceCents: null, ourCostCents: null, marginPct: null, sourced: false,
      });
    }
  }

  const items = [...carriedByProduct.values(), ...notCarried].sort((a, b) => b.clicks - a.clicks);
  return { items, totalCurated: market.length, capped };
}
