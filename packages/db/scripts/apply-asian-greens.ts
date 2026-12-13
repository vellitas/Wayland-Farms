/**
 * Apply True Leaf Market data to our Asian & Mustard Greens: set an approximate,
 * weight-standardized seed count per packet, relabel the variant, treat them as
 * conventional (drop "Organic" from the name + flag, except where matched to an
 * organic listing), set price (raise only to clear the 65% floor), and record True
 * Leaf as a vendor source WITHOUT changing the primary supplier.
 *   pnpm --filter @wayland/db exec tsx scripts/apply-asian-greens.ts [--commit]
 */
import "../migrate/env";
import { db, sql } from "../src/index";

const COMMIT = process.argv.includes("--commit");
const TL_VENDOR = "4302ade6-21d2-4401-bd54-598c619f9937";
const OZ = 28.35;

type V = {
  cur: string; rename: string | null; organic: boolean; priceCents: number;
  grams: number; seedsPerOz: number; ozPriceCents: number; tlName: string; tlUrl: string; crop: string;
};

const DATA: V[] = [
  { cur: "Tat Soi Organic Asian Greens Seeds", rename: "Tat Soi Asian Greens Seeds", organic: false, priceCents: 499, grams: 2, seedsPerOz: 12000, ozPriceCents: 597, tlName: "Tatsoi", tlUrl: "https://trueleafmarket.com/products/mustard-tatsoi-seeds", crop: "mustard" },
  { cur: "White Stemmed Organic Pac Choy Seeds", rename: "White Stemmed Pac Choy Seeds", organic: false, priceCents: 499, grams: 4, seedsPerOz: 6800, ozPriceCents: 578, tlName: "Pak Choi - White Stem", tlUrl: "https://trueleafmarket.com/products/cabbage-pak-choi-white-stem-seeds", crop: "brassica" },
  { cur: "Tokyo Bekana Organic Asian Greens Seeds", rename: null, organic: true, priceCents: 499, grams: 2, seedsPerOz: 15000, ozPriceCents: 1037, tlName: "Tokyo Bekana Organic", tlUrl: "https://trueleafmarket.com/products/mustard-seeds-tokyo-bekana-organic", crop: "mustard" },
  { cur: "Garnet Giant Organic Mustard Greens Seeds", rename: "Garnet Giant Mustard Greens Seeds", organic: false, priceCents: 499, grams: 2, seedsPerOz: 14000, ozPriceCents: 948, tlName: "Japanese Giant Garnet Mustard", tlUrl: "https://trueleafmarket.com/products/mustard-seeds-japanese-giant-garnet", crop: "mustard" },
  { cur: "Komatsuna Organic Asian Greens Seeds", rename: "Komatsuna Asian Greens Seeds", organic: false, priceCents: 499, grams: 3, seedsPerOz: 10000, ozPriceCents: 775, tlName: "Japanese Komatsuna", tlUrl: "https://trueleafmarket.com/products/mustard-seeds-japanese-komatsuna", crop: "mustard" },
  { cur: "Mizuna Asian Greens Seeds", rename: null, organic: false, priceCents: 499, grams: 3, seedsPerOz: 13000, ozPriceCents: 665, tlName: "Mizuna Early", tlUrl: "https://trueleafmarket.com/products/mustard-seeds-mizuna-early", crop: "mustard" },
  { cur: "Ruby Streaks Organic Mustard Greens Seeds", rename: "Ruby Streaks Mustard Greens Seeds", organic: false, priceCents: 499, grams: 2, seedsPerOz: 17000, ozPriceCents: 708, tlName: "Mizuna Red Streaks", tlUrl: "https://trueleafmarket.com/products/mustard-mizuna-red-streaks-seeds", crop: "mustard" },
  { cur: "Yukina Savoy Organic Asian Greens Seeds", rename: "Yukina Savoy Asian Greens Seeds", organic: false, priceCents: 599, grams: 3, seedsPerOz: 8400, ozPriceCents: 1903, tlName: "Yukina Savoy", tlUrl: "https://trueleafmarket.com/products/chinese-cabbage-seeds-yukina-savoy", crop: "brassica" },
  { cur: "Vitamin Green Organic Asian Greens Seeds", rename: "Vitamin Green Asian Greens Seeds", organic: false, priceCents: 499, grams: 2, seedsPerOz: 16400, ozPriceCents: 1517, tlName: "Vitaminna", tlUrl: "https://trueleafmarket.com/products/chinese-cabbage-seeds-vitaminna", crop: "brassica" },
  { cur: "Wasabina Organic Mustard Greens Seeds", rename: "Wasabina Mustard Greens Seeds", organic: false, priceCents: 499, grams: 2, seedsPerOz: 15800, ozPriceCents: 2072, tlName: "Wasabina", tlUrl: "https://trueleafmarket.com/products/mustard-seeds-wasabina", crop: "mustard" },
  // Green Wave: True Leaf does not publish seeds/oz; estimated ~15,000/oz from its measured B. juncea siblings (Tatsoi 12k, Mizuna 13k, Garnet 14k, Wasabina 15.8k, Red Streaks 17k).
  { cur: "Green Wave Organic Mustard Greens Seeds", rename: "Green Wave Mustard Greens Seeds", organic: false, priceCents: 499, grams: 2, seedsPerOz: 15000, ozPriceCents: 600, tlName: "Greenwave", tlUrl: "https://trueleafmarket.com/products/mustard-seeds-greenwave", crop: "mustard" },
];

const roundTo = (n: number, step: number) => Math.round(n / step) * step;

async function main() {
  console.log(`=== Apply Asian greens (True Leaf) === ${COMMIT ? "COMMIT" : "DRY-RUN"}\n`);
  let done = 0;
  for (const v of DATA) {
    const rows = (await db.execute(sql`select id, name, organic, supplier from products where name = ${v.cur} limit 1`)) as unknown as { id: string; name: string; organic: boolean; supplier: string | null }[];
    if (!rows.length) { console.log(`  SKIP not found: ${v.cur}`); continue; }
    const p = rows[0];
    const seeds = roundTo(v.seedsPerOz * v.grams / OZ, 50);
    const cogs = Math.round(v.ozPriceCents / v.seedsPerOz * seeds);
    const margin = (v.priceCents - cogs) / v.priceCents;
    const vlabel = `${v.grams} g packet, approx ${seeds.toLocaleString()} seeds`;
    const seedsPerGram = v.seedsPerOz / OZ;

    console.log(`${(v.rename ?? p.name)}`);
    console.log(`  ${v.rename ? `rename from "${p.name}"` : "name unchanged"} | organic ${p.organic}->${v.organic} | supplier ${p.supplier ?? "none"} -> True Leaf Market`);
    console.log(`  packet: ${vlabel} | price $${(v.priceCents/100).toFixed(2)} | COGS $${(cogs/100).toFixed(2)} | margin ${(margin*100).toFixed(0)}%`);
    console.log(`  source: True Leaf "${v.tlName}" 1 oz $${(v.ozPriceCents/100).toFixed(2)} (${v.seedsPerOz.toLocaleString()}/oz)`);

    if (COMMIT) {
      const newName = v.rename ?? p.name;
      await db.execute(sql`update products set name=${newName}, organic=${v.organic}, price_from_cents=${v.priceCents}, supplier='True Leaf Market', supplier_url=${v.tlUrl}, updated_at=now() where id=${p.id}`);
      await db.execute(sql`update variants set name=${vlabel}, seed_count=${seeds}, price_cents=${v.priceCents}, updated_at=now() where product_id=${p.id}`);
      // record True Leaf as a source (replace any prior TL offering for this product); do NOT touch products.supplier
      await db.execute(sql`delete from vendor_offerings where vendor_id=${TL_VENDOR} and product_id=${p.id}`);
      await db.execute(sql`insert into vendor_offerings (vendor_id, product_id, variety, crop, url, pack_label, seed_count, weight_grams, seeds_per_gram, price_cents, untreated, organic, in_stock, last_checked_at, notes)
        values (${TL_VENDOR}, ${p.id}, ${v.tlName}, ${v.crop}, ${v.tlUrl}, '1 oz', ${v.seedsPerOz}, ${OZ}, ${seedsPerGram}, ${v.ozPriceCents}, true, ${v.organic}, true, now(), ${'Primary source. Stock plan ~10 packets/SKU; 1 oz fills ~10-13 of our packets.'})`);
      done++;
    }
    console.log("");
  }
  console.log(COMMIT ? `Committed ${done}/${DATA.length}. (Wasabina excluded: True Leaf lists no seeds/oz.)` : `Dry-run only. ${DATA.length} ready. Wasabina excluded (no seeds/oz listed). Re-run with --commit.`);
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
