import { db, sql } from "@wayland/db";
import { recommendedPacket, type PacketRec } from "./packet-policy";

/**
 * Connects the sourcing database (vendor_offerings, priced per 1,000 seeds) to our
 * catalog by matching on a normalized variety name, so the pricing view can show
 * the real bulk cost and a cost-aware recommended packet size per product. We keep
 * the cheapest qualifying BULK offering (>= 500 seeds, untreated, in stock).
 */

const SEEDS_PER_GRAM: Record<string, number> = {
  pepper: 130, tomato: 300, tomatillo: 600, eggplant: 250, herb: 500, basil: 600, flower: 300, lettuce: 800,
  bean: 3, pea: 3, "sweet pea": 8, "hyacinth bean": 1.5, corn: 4, squash: 7, pumpkin: 5, gourd: 5,
  cucumber: 35, melon: 30, watermelon: 25, okra: 18, sunflower: 20, nasturtium: 7, castor: 2,
  carrot: 800, onion: 250, beet: 55, radish: 90, celery: 2500, celeriac: 2500, arugula: 550,
  spinach: 90, kale: 300, broccoli: 350, cabbage: 300,
};
const DEFAULT_SPG = 150;

// Strip accents, punctuation, and crop/filler words so "Jalapeno Pepper" and a
// vendor's "Jalapeño" land on the same key.
function normName(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|f1|hybrid|op|hot|sweet|the|a)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

// Species fallback: we and the vendors often carry different cultivars of the same
// species, so exact-name matching misses them. Within a species, bulk seed cost is
// similar, so the cheapest same-species bulk offering is a sound cost proxy.
const SPECIES = ["ground cherry", "sweet pea", "hyacinth bean", "bells of ireland", "morning glory",
  "basil", "cilantro", "coriander", "dill", "oregano", "thyme", "sage", "spearmint", "peppermint", "mint", "parsley", "rosemary", "lavender", "fennel", "chamomile", "stevia", "cumin", "anise", "marjoram", "tarragon", "chive", "catnip", "borage",
  "marigold", "zinnia", "sunflower", "cosmos", "nasturtium", "poppy", "calendula", "aster", "celosia", "amaranth", "columbine", "pansy", "viola", "milkweed", "castor", "cockscomb", "pincushion", "blazingstar", "primrose", "hollyhock", "snapdragon", "salvia", "gomphrena", "drumstick",
  "cucumber", "celeriac", "celery", "carrot", "corn", "squash", "eggplant", "watermelon", "melon", "arugula", "lettuce", "kale", "radish", "beet", "spinach", "broccoli", "cabbage", "onion", "okra", "pumpkin", "gourd", "tomatillo", "bean", "pea"];
function speciesOf(s: string): string | null { const n = s.toLowerCase(); for (const sp of SPECIES) if (new RegExp(`\\b${sp}\\b`).test(n)) return sp; return null; }
// Species for packet sizing (includes pepper/tomato, which the match normalizer strips).
function packetSpecies(name: string): string | null {
  const n = name.toLowerCase();
  if (/\b(pepper|chile|chili)\b/.test(n)) return "pepper";
  if (/\btomato\b/.test(n)) return "tomato";
  return speciesOf(name);
}

export type BulkCost = {
  costPer1000Cents: number;
  vendorName: string;
  packet: PacketRec; // by count (small seeds) or by weight (large seeds)
  matchType: "exact" | "species";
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
    if (!sc && o.weight_grams && o.weight_grams > 0) {
      const spg = o.seeds_per_gram || SEEDS_PER_GRAM[speciesOf(o.variety) ?? ""] || SEEDS_PER_GRAM[o.crop ?? ""] || DEFAULT_SPG;
      sc = Math.round(o.weight_grams * spg);
    }
    if (!sc || sc < 500) return null; // bulk only
    return Math.round((o.price_cents * 1000) / sc);
  };

  const byKey = new Map<string, { c: number; v: string }>();
  const bySpecies = new Map<string, { c: number; v: string }>();
  for (const o of offs) {
    const c = cost1000(o);
    if (c == null) continue;
    const k = normName(o.variety);
    const cur = byKey.get(k);
    if (!cur || c < cur.c) byKey.set(k, { c, v: o.vendor });
    const sp = speciesOf(o.variety);
    if (sp) { const s = bySpecies.get(sp); if (!s || c < s.c) bySpecies.set(sp, { c, v: o.vendor }); }
  }

  const map = new Map<string, BulkCost>();
  for (const p of prods) {
    let hit = byKey.get(normName(p.name));
    let matchType: "exact" | "species" = "exact";
    if (!hit) { const sp = speciesOf(p.name); const s = sp ? bySpecies.get(sp) : undefined; if (s) { hit = s; matchType = "species"; } }
    if (!hit) continue;
    const packet = recommendedPacket(hit.c, packetSpecies(p.name));
    if (packet == null) continue;
    map.set(p.id, { costPer1000Cents: hit.c, vendorName: hit.v, packet, matchType });
  }
  return map;
}
