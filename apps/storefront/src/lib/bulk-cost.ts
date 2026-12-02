import { db, sql } from "@wayland/db";
import { recommendedPacketSeeds } from "./packet-policy";

/**
 * Connects the sourcing database (vendor_offerings, priced per 1,000 seeds) to our
 * catalog by matching on a normalized variety name, so the pricing view can show
 * the real bulk cost and a cost-aware recommended packet size per product. We keep
 * the cheapest qualifying BULK offering (>= 500 seeds, untreated, in stock).
 */

const SEEDS_PER_GRAM: Record<string, number> = { pepper: 130, tomato: 300, tomatillo: 600, eggplant: 250, herb: 500, basil: 600, flower: 300, lettuce: 800 };
const DEFAULT_SPG = 150;

// Strip accents, punctuation, and crop/filler words so "Jalapeno Pepper" and a
// vendor's "Jalapeño" land on the same key.
function normName(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|f1|hybrid|op|hot|sweet|the|a)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

export type BulkCost = {
  costPer1000Cents: number;
  vendorName: string;
  recommendedSeeds: number;
};

export async function getBulkCostByProduct(): Promise<Map<string, BulkCost>> {
  const prods = (await db.execute(sql`select id, name from products where enabled = true`)) as unknown as { id: string; name: string }[];
  const offs = (await db.execute(sql`
    select o.variety, o.crop, o.seed_count, o.weight_grams, o.seeds_per_gram, o.price_cents, ven.name vendor
    from vendor_offerings o join vendors ven on ven.id = o.vendor_id
    where o.in_stock = true and o.untreated = true`)) as unknown as {
    variety: string; crop: string | null; seed_count: number | null; weight_grams: number | null; seeds_per_gram: number | null; price_cents: number; vendor: string;
  }[];

  const cost1000 = (o: typeof offs[number]): number | null => {
    let sc = o.seed_count ?? 0;
    if (!sc && o.weight_grams && o.weight_grams > 0) sc = Math.round(o.weight_grams * (o.seeds_per_gram || SEEDS_PER_GRAM[o.crop ?? ""] || DEFAULT_SPG));
    if (!sc || sc < 500) return null; // bulk only
    return Math.round((o.price_cents * 1000) / sc);
  };

  const byKey = new Map<string, { c: number; v: string }>();
  for (const o of offs) {
    const c = cost1000(o);
    if (c == null) continue;
    const k = normName(o.variety);
    const cur = byKey.get(k);
    if (!cur || c < cur.c) byKey.set(k, { c, v: o.vendor });
  }

  const map = new Map<string, BulkCost>();
  for (const p of prods) {
    const hit = byKey.get(normName(p.name));
    if (!hit) continue;
    const rec = recommendedPacketSeeds(hit.c);
    if (rec == null) continue;
    map.set(p.id, { costPer1000Cents: hit.c, vendorName: hit.v, recommendedSeeds: rec });
  }
  return map;
}
