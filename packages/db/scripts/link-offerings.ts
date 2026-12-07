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

  // 4. Subset pass: a vendor listing often omits a descriptor our product name has
  // ("Toronjina" vs "Toronjina Cherry"), so exact match misses it and we fall back to
  // a pricier linked vendor. Link a still-unlinked offering when its variety tokens are
  // ALL contained in exactly ONE product's tokens. Uniqueness is the safety guard: a
  // generic single token ("black") that fits many products stays unlinked (no mislink).
  const prodTokens = prods.map((p) => ({ id: p.id, tokens: linkKey(p.name).split(" ").filter(Boolean) })).filter((p) => p.tokens.length);
  const stillOpen = (await db.execute(sql`select id, variety from vendor_offerings where product_id is null`)) as unknown as { id: string; variety: string }[];
  let linked2 = 0;
  for (const o of stillOpen) {
    const ot = linkKey(o.variety).split(" ").filter(Boolean);
    if (!ot.length) continue;
    const matches = prodTokens.filter((p) => ot.every((t) => p.tokens.includes(t)));
    if (matches.length !== 1) continue; // none, or ambiguous -> leave unlinked
    await db.execute(sql`update vendor_offerings set product_id = ${matches[0]!.id}, updated_at = now() where id = ${o.id}`);
    linkedProducts.add(matches[0]!.id);
    linked2++;
  }

  console.log(`Backfilled seeds-per-gram on ${backfilled} weight-sold offerings.`);
  console.log(`Linked ${linked} offerings (exact) + ${linked2} (subset) to ${linkedProducts.size} distinct products.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
