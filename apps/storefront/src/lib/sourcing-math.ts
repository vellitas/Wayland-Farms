/**
 * Pure sourcing math (no database import) so it can run on both server and
 * client. Normalizes however a vendor sells seed to a seed count and a cost per
 * 1,000 seeds, the one unit that makes offerings comparable.
 */

export const OZ_TO_GRAMS = 28.35;

// Rough seeds-per-gram by crop. Estimates; override per offering when a vendor
// page gives an exact count (e.g. Adaptive Seeds often does).
export const CROP_SEEDS_PER_GRAM: Record<string, number> = {
  pepper: 130,
  tomato: 300,
  tomatillo: 600,
  eggplant: 250,
  cucumber: 35,
  melon: 30,
  squash: 7,
  pumpkin: 5,
  bean: 3,
  pea: 3,
  corn: 4,
  lettuce: 800,
  basil: 600,
  herb: 500,
  flower: 300,
};
export const DEFAULT_SEEDS_PER_GRAM = 150;
export const PACKET_MAX_SEEDS = 500; // at or below this we flag "packet, not bulk"

export function seedsPerGramFor(crop?: string | null, override?: number | null): number {
  if (override && override > 0) return override;
  const key = (crop ?? "").trim().toLowerCase();
  return CROP_SEEDS_PER_GRAM[key] ?? DEFAULT_SEEDS_PER_GRAM;
}

/** Parse a pack label like "1/2 oz", "5 g", or "100 seeds" into grams or a count. */
export function parsePack(label: string): { weightGrams?: number; seedCount?: number } {
  const s = label.trim().toLowerCase();
  const numMatch = s.match(/(\d+\s*\/\s*\d+|\d*\.?\d+)/);
  if (!numMatch || !numMatch[1]) return {};
  const raw = numMatch[1].replace(/\s+/g, "");
  let value: number;
  if (raw.includes("/")) {
    const parts = raw.split("/").map(Number);
    const a = parts[0];
    const b = parts[1];
    value = a != null && b ? a / b : NaN;
  } else {
    value = parseFloat(raw);
  }
  if (!Number.isFinite(value)) return {};
  if (/(oz|ounce)/.test(s)) return { weightGrams: value * OZ_TO_GRAMS };
  if (/(kg|kilogram)/.test(s)) return { weightGrams: value * 1000 };
  if (/\bg\b|gram/.test(s)) return { weightGrams: value };
  if (/(seed|ct|count|pk|pack|pellet)/.test(s)) return { seedCount: Math.round(value) };
  return {}; // unknown unit: let the user enter count or weight directly
}

/** Normalize an offering to a seed count. */
export function normalizeSeedCount(input: {
  seedCount?: number | null;
  weightGrams?: number | null;
  seedsPerGram?: number | null;
  crop?: string | null;
}): number | null {
  if (input.seedCount && input.seedCount > 0) return input.seedCount;
  if (input.weightGrams && input.weightGrams > 0) {
    return Math.round(input.weightGrams * seedsPerGramFor(input.crop, input.seedsPerGram));
  }
  return null;
}

export function costPer1000Cents(priceCents: number, seedCount: number | null): number | null {
  if (!seedCount || seedCount <= 0) return null;
  return Math.round((priceCents * 1000) / seedCount);
}

// Species keywords for same-species cost proxies and suggestions. Within a species
// bulk seed cost is similar, so the cheapest same-species offering is a sound guide
// even when no vendor carries our exact cultivar. Longer/multi-word first.
export const SEED_SPECIES = [
  "ground cherry", "sweet pea", "hyacinth bean", "bells of ireland", "morning glory", "asian greens",
  "pepper", "tomato", "basil", "cilantro", "coriander", "dill", "oregano", "thyme", "sage", "spearmint",
  "peppermint", "mint", "parsley", "rosemary", "lavender", "fennel", "chamomile", "stevia", "cumin", "anise",
  "marjoram", "tarragon", "chive", "catnip", "borage",
  "marigold", "zinnia", "sunflower", "cosmos", "nasturtium", "poppy", "calendula", "aster", "celosia",
  "amaranth", "columbine", "pansy", "viola", "milkweed", "castor", "cockscomb", "pincushion", "blazingstar",
  "primrose", "hollyhock", "snapdragon", "salvia", "gomphrena", "drumstick",
  "cucumber", "celeriac", "celery", "carrot", "corn", "squash", "eggplant", "watermelon", "melon", "arugula",
  "lettuce", "kale", "radish", "beet", "spinach", "broccoli", "cabbage", "onion", "okra", "pumpkin", "gourd",
  "tomatillo", "bean", "pea",
];

// Non-seed catalog items (crawled from mixed collections) that must never be
// treated as a seed source.
const SUPPLY = /\b(trellis|support|stake|net|netting|row ?cover|cover|fertiliz|inoculant|marker|label|kit|cage|clip|twine|mulch|plant ?food|tool|tapener|tapetool|tape|tie|book|gift ?card|apparel|sticker|magnet|trap|lure|beetle|spray|repellent|bait|fungicide|pesticide|insecticide|soap|oil|hoop|dome|tray|\bpot\b|\bpots\b|\bmat\b|scoop|sieve|wire|clamp|hook|stand|cane|frame|grow ?bag|planter)\b/i;

// Normalized, token-sorted key for a variety/product name, so "Corn Black Aztec"
// and "Black Aztec Corn Seeds" compare equal (same basis used when linking).
function varietyKey(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|certified|untreated|treated|bulk|f1|hybrid|op|hot|sweet|the|a|mix)\b/g, " ")
    .replace(/\s+/g, " ").trim().split(" ").filter(Boolean).sort().join(" ");
}

/** True when an offering's variety is the SAME cultivar as a product (exact match),
 *  vs a same-species proxy. */
export function sameVariety(offeringVariety: string, productName: string): boolean {
  const a = varietyKey(offeringVariety), b = varietyKey(productName);
  return a.length > 0 && a === b;
}

/** The species keyword a name belongs to (for cost proxies / suggestions), or null.
 *  Guards against look-alikes: supplies, and "corn salad" (mache, not maize). Primary
 *  crops (tomato, pepper) win so a variety name that merely contains another species
 *  word (e.g. "Sweet Pea Currant Tomato") classifies as the real crop. */
export function speciesOf(name: string): string | null {
  const n = name.toLowerCase();
  if (SUPPLY.test(n)) return null;
  if (/\bcorn\s*salad\b|\bm[aâ]che\b/.test(n)) return null; // mache, not maize
  if (/\btomato(e?s)?\b/.test(n)) return "tomato";
  if (/\b(peppers?|chile|chili|chilli)\b/.test(n)) return "pepper";
  for (const sp of SEED_SPECIES) if (new RegExp(`\\b${sp}\\b`).test(n)) return sp;
  return null;
}
