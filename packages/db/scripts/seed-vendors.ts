import "../migrate/env";
import { db, schema, eq } from "../src/index";

/**
 * Seed the owner's preferred seed vendors. Idempotent: skips a vendor that
 * already exists by name. Preference rank is lower = more preferred.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/seed-vendors.ts
 */

type V = {
  name: string; url?: string; rank: number;
  freeShip?: number; sellsByWeight?: boolean; organicFocus?: boolean; notes?: string;
};

const VENDORS: V[] = [
  { name: "True Leaf Market", url: "https://trueleafmarket.com/", rank: 10, notes: "Preferred." },
  { name: "High Mowing Seeds", url: "https://www.highmowingseeds.com/", rank: 15, organicFocus: true, notes: "Favorite source for organic seed." },
  { name: "Seed Savers Exchange", url: "https://shop.seedsavers.org/", rank: 15, notes: "Preferred when larger quantity size options are available." },
  { name: "SanDia Seed", url: "https://www.sandiaseed.com/collections/bulk-seeds", rank: 20, sellsByWeight: true, freeShip: 3000, notes: "Bulk by weight; free shipping over $30; hard-to-find peppers. Owner usually selects 1/2 oz." },
  { name: "A.W. Whaley", url: "https://awhaley.com/", rank: 30 },
  { name: "Johnny's Selected Seeds", url: "https://www.johnnyseeds.com/", rank: 30 },
  { name: "Adaptive Seeds", url: "https://www.adaptiveseeds.com/", rank: 30, sellsByWeight: true, notes: "Product pages often state seeds per gram." },
  { name: "Organic India Seeds", url: "https://www.organicindiaseeds.com", rank: 35, organicFocus: true, notes: "Prices improve with the number of items ordered." },
  { name: "Commonwealth Seeds", url: "https://commonwealthseeds.com/", rank: 40, notes: "Limited selection, hard-to-find seed." },
  { name: "Holmes Seed", url: "https://www.holmesseed.com/", rank: 40, notes: "Untreated seed (e.g. Scotch Bonnet Jamaican Yellow untreated)." },
  { name: "Osborne Seed", url: "https://www.osborneseed.com/", rank: 45 },
  { name: "Ball Seed", url: "https://www.ballseed.com/", rank: 55, notes: "Webtrack wholesale portal; bulk only; price is per 1,000 seeds (1H=100, 1K=1,000, 5K=5,000). Import exports via scripts/import-ballseed.ts. Have ordered Black Pearl from them." },
  { name: "UF Seeds", url: "https://www.ufseeds.com/", rank: 50 },
  { name: "Harris Seeds", url: "https://www.harrisseeds.com/", rank: 60, notes: "Not a favorite, but has purchased." },
  { name: "Geo Seed", url: "https://0201.nccdn.net/1_2/000/000/185/bf3/geo-price-g26_merged-1.pdf", rank: 65, notes: "Antiquated PDF price list, no technology; good seed; never purchased yet." },
  { name: "Tomato Growers Supply", url: "https://tomatogrowers.com/", rank: 70, notes: "Good selection but generally too expensive." },
  { name: "Pepper Joe's", url: "https://pepperjoe.com/", rank: 90, notes: "Hard-to-find only; prices eat margin even at 100 seeds; mostly for seed-increase." },
];

async function main() {
  let added = 0, skipped = 0;
  for (const v of VENDORS) {
    const existing = await db.query.vendors.findFirst({ where: eq(schema.vendors.name, v.name), columns: { id: true } });
    if (existing) { skipped++; continue; }
    await db.insert(schema.vendors).values({
      name: v.name,
      url: v.url ?? null,
      preferenceRank: v.rank,
      freeShipThresholdCents: v.freeShip ?? null,
      sellsByWeight: v.sellsByWeight ?? false,
      organicFocus: v.organicFocus ?? false,
      notes: v.notes ?? null,
    });
    added++;
  }
  console.log(`Vendors seeded: ${added} added, ${skipped} already present.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
