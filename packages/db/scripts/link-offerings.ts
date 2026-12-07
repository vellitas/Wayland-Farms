import "../migrate/env";
import { db, sql } from "../src/index";

/**
 * Link vendor_offerings to our catalog products so the buy-plan optimizer can run.
 * Ordering is high-stakes (buy the RIGHT variety), so we link only on an EXACT
 * variety match (token-sorted normalized name, to absorb word-order differences
 * like "Corn Black Aztec" vs "Black Aztec Corn"), never the species fallback used
 * for cost estimates. Also backfills species seeds-per-gram on weight-sold
 * offerings that lack it, so big seeds (beans, corn, squash) normalize correctly.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/link-offerings.ts
 */

const SPG: Record<string, number> = {
  pepper: 130, tomato: 300, tomatillo: 600, eggplant: 250, herb: 500, basil: 600, flower: 300, lettuce: 800,
  bean: 3, pea: 3, "sweet pea": 8, "hyacinth bean": 1.5, corn: 4, squash: 7, pumpkin: 5, gourd: 5,
  cucumber: 35, melon: 30, watermelon: 25, okra: 18, sunflower: 20, nasturtium: 7, castor: 2,
  carrot: 800, onion: 250, beet: 55, radish: 90, celery: 2500, celeriac: 2500, arugula: 550,
  spinach: 90, kale: 300, broccoli: 350, cabbage: 300,
  dill: 800, thyme: 3000, oregano: 8000, parsley: 600, cilantro: 80, rosemary: 900, sage: 170,
  mint: 15000, lavender: 900, fennel: 200, marigold: 300, zinnia: 150, cosmos: 200, poppy: 10000,
  calendula: 100, aster: 500, celosia: 1400, amaranth: 1500, snapdragon: 6000,
};
const SPECIES = Object.keys(SPG).concat(["ground cherry", "milkweed", "columbine", "pansy", "viola", "cockscomb", "pincushion", "blazingstar"]);
function speciesOf(s: string): string | null { const n = s.toLowerCase(); for (const sp of SPECIES) if (new RegExp(`\\b${sp}\\b`).test(n)) return sp; return null; }

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|f1|hybrid|op|hot|sweet|the|a|mix)\b/g, " ")
  .replace(/\s+/g, " ").trim();
const linkKey = (s: string) => norm(s).split(" ").filter(Boolean).sort().join(" ");

async function main() {
  // 1. Backfill species seeds-per-gram on weight-sold offerings lacking it.
  const needSpg = (await db.execute(sql`select id, variety, crop from vendor_offerings where seed_count is null and weight_grams > 0 and seeds_per_gram is null`)) as unknown as { id: string; variety: string; crop: string | null }[];
  let backfilled = 0;
  for (const o of needSpg) {
    const spg = SPG[speciesOf(o.variety) ?? ""] ?? SPG[o.crop ?? ""];
    if (!spg) continue;
    await db.execute(sql`update vendor_offerings set seeds_per_gram = ${spg}, updated_at = now() where id = ${o.id}`);
    backfilled++;
  }

  // 2. Build product link keys; drop ambiguous keys (one key -> multiple products).
  const prods = (await db.execute(sql`select id, name from products where enabled = true`)) as unknown as { id: string; name: string }[];
  const keyToProduct = new Map<string, string | null>(); // null marks ambiguous
  for (const p of prods) {
    const k = linkKey(p.name);
    if (!k) continue;
    if (keyToProduct.has(k)) { if (keyToProduct.get(k) !== p.id) keyToProduct.set(k, null); }
    else keyToProduct.set(k, p.id);
  }

  // 3. Link each offering whose variety exactly matches one product.
  const offs = (await db.execute(sql`select id, variety, product_id from vendor_offerings`)) as unknown as { id: string; variety: string; product_id: string | null }[];
  let linked = 0;
  const linkedProducts = new Set<string>();
  for (const o of offs) {
    const pid = keyToProduct.get(linkKey(o.variety));
    if (!pid) continue; // no match or ambiguous
    linkedProducts.add(pid);
    if (o.product_id === pid) continue;
    await db.execute(sql`update vendor_offerings set product_id = ${pid}, updated_at = now() where id = ${o.id}`);
    linked++;
  }

  // Crop families, so links never cross crops (a "Diamond" pepper must not link to a
  // "Diamond" eggplant). Maps both category names and offering crop tags to a canon.
  const CROP_ALIAS: Record<string, string> = {
    chile: "pepper", chiles: "pepper", pepper: "pepper", peppers: "pepper",
    tomato: "tomato", tomatoes: "tomato", tomatillo: "tomatillo", eggplant: "eggplant",
    corn: "corn", bean: "bean", beans: "bean", pea: "pea", peas: "pea",
    squash: "squash", pumpkin: "pumpkin", gourd: "gourd", cucumber: "cucumber",
    melon: "melon", melons: "melon", watermelon: "watermelon",
    herb: "herb", herbs: "herb", flower: "flower", flowers: "flower", sunflower: "flower", sunflowers: "flower", prairie: "flower",
    lettuce: "lettuce", greens: "greens", "leafy vegetables": "greens", "asian & mustard greens": "greens", arugula: "greens",
    kale: "kale", chard: "chard", spinach: "spinach", carrot: "carrot", beet: "beet", radish: "radish",
    onion: "onion", leek: "leek", celery: "celery", fennel: "fennel", okra: "okra", turnip: "turnip", artichoke: "artichoke",
    broccoli: "brassica", cabbage: "brassica", cauliflower: "brassica", kohlrabi: "brassica", "brussels sprouts": "brassica", collard: "brassica",
  };
  const canon = (s?: string | null) => (s ? CROP_ALIAS[s.toLowerCase().trim()] ?? null : null);

  // Product -> set of canon crops (from its categories).
  const pcRows = (await db.execute(sql`select pc.product_id pid, c.name from product_categories pc join categories c on c.id = pc.category_id`)) as unknown as { pid: string; name: string }[];
  const prodCrops = new Map<string, Set<string>>();
  for (const r of pcRows) { const cr = canon(r.name); if (!cr) continue; const s = prodCrops.get(r.pid) ?? new Set(); s.add(cr); prodCrops.set(r.pid, s); }

  // 4. Cleanup: unlink any offering whose crop clearly differs from its linked product
  // (removes cross-crop mislinks). Only when BOTH crops are known, so uncertain cases stay.
  const linkedRows = (await db.execute(sql`select id, crop, variety, product_id from vendor_offerings where product_id is not null`)) as unknown as { id: string; crop: string | null; variety: string; product_id: string }[];
  let unlinked = 0;
  for (const o of linkedRows) {
    const oc = canon(o.crop); const pcs = prodCrops.get(o.product_id);
    if (!oc || !pcs || pcs.size === 0) continue;
    if (!pcs.has(oc)) { await db.execute(sql`update vendor_offerings set product_id = null where id = ${o.id}`); unlinked++; }
  }

  const prodTokens = prods.map((p) => ({ id: p.id, tokens: linkKey(p.name).split(" ").filter(Boolean), crops: prodCrops.get(p.id) ?? new Set<string>() })).filter((p) => p.tokens.length);
  const prodById = new Map(prodTokens.map((p) => [p.id, p]));

  // Form/type descriptors a vendor may add or drop without changing the cultivar. A
  // subset link is only safe if the product's EXTRA words are all type words (so
  // "Toronjina" -> "Toronjina Cherry" links, but "Calwonder" -> "Golden Calwonder"
  // does not: "golden" is a cultivar word, not a type).
  const TYPE = new Set(["cherry", "grape", "paste", "plum", "slicing", "slicer", "beefsteak", "cocktail", "saladette", "bell", "pickling", "bush", "pole", "bunching", "baby", "mini", "miniature", "dwarf", "cutting", "storage", "snack", "snacking", "roma", "heirloom", "standard"]);
  // Colors/adjectives distinguish cultivars, so a LONE one of these is not a safe
  // subset key ("Sweet Chocolate" -> just "chocolate" must not match "Mini Chocolate
  // Bell"). A distinctive single token ("toronjina") is fine.
  const GENERIC = new Set(["red", "yellow", "orange", "purple", "black", "white", "green", "blue", "pink", "chocolate", "golden", "gold", "brown", "striped", "speckled", "giant", "early", "large", "mix", "mixed", "mild", "dark", "light", "variegated"]);
  const subsetOk = (ot: string[], p: { tokens: string[] }) => {
    if (ot.length < 2 && GENERIC.has(ot[0] ?? "")) return false;
    return ot.every((t) => p.tokens.includes(t)) && p.tokens.filter((t) => !ot.includes(t)).every((t) => TYPE.has(t));
  };

  // 4b. Undo earlier loose subset links: a same-crop link whose extra product words
  // are NOT all type descriptors (e.g. Calwonder -> Golden Calwonder). Leaves exact
  // links (no extra words) and genuine manual links (neither name a subset) intact.
  let unlooped = 0;
  for (const o of linkedRows) {
    const p = prodById.get(o.product_id); if (!p) continue;
    const ot = linkKey(o.variety).split(" ").filter(Boolean); if (!ot.length) continue;
    const isSubset = ot.every((t) => p.tokens.includes(t));
    if (isSubset && ot.length < p.tokens.length && !subsetOk(ot, p)) {
      await db.execute(sql`update vendor_offerings set product_id = null where id = ${o.id}`); unlooped++;
    }
  }

  // 5. Subset pass: link a still-unlinked offering when its variety tokens are all in
  // exactly ONE product of the SAME crop and the product's extra words are all type words.
  const stillOpen = (await db.execute(sql`select id, variety, crop from vendor_offerings where product_id is null`)) as unknown as { id: string; variety: string; crop: string | null }[];
  let linked2 = 0;
  for (const o of stillOpen) {
    const ot = linkKey(o.variety).split(" ").filter(Boolean);
    if (!ot.length) continue;
    const oc = canon(o.crop);
    const matches = prodTokens.filter((p) => (!oc || p.crops.size === 0 || p.crops.has(oc)) && subsetOk(ot, p));
    if (matches.length !== 1) continue;
    await db.execute(sql`update vendor_offerings set product_id = ${matches[0]!.id}, updated_at = now() where id = ${o.id}`);
    linkedProducts.add(matches[0]!.id);
    linked2++;
  }

  console.log(`Backfilled seeds-per-gram on ${backfilled} weight-sold offerings.`);
  console.log(`Unlinked ${unlinked} cross-crop + ${unlooped} loose subset mislinks.`);
  console.log(`Linked ${linked} offerings (exact) + ${linked2} (subset) to ${linkedProducts.size} distinct products.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
