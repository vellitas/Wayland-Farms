import "../migrate/env";
import { db, sql } from "../src/index";

/** Re-price every bundle product to a target blended margin from its component cost
 *  (variant.cost_cents = sum of components). Price rounds up to $X.99, floor $4.99.
 *  Usage: tsx scripts/reprice-bundles.ts [targetPct]  (default 0.80) */
const TARGET = Number(process.argv.find((a) => /^0?\.\d+$/.test(a))) || 0.80;
const nicePrice = (cost: number) => Math.max(Math.ceil((cost / (1 - TARGET)) / 100) * 100 - 1, 499);

(async () => {
  const rows = (await db.execute(sql`
    select p.id, p.name, p.price_from_cents price, v.id vid, v.cost_cents cost
    from products p join variants v on v.product_id = p.id
    where p.sku like 'BUNDLE-%'`)) as unknown as { id: string; name: string; price: number | null; vid: string; cost: number | null }[];
  console.log(`Re-pricing ${rows.length} bundles to ${(TARGET * 100).toFixed(0)}% target:`);
  for (const r of rows) {
    if (r.cost == null) { console.log(`   SKIP (no cost) ${r.name}`); continue; }
    const price = nicePrice(r.cost);
    await db.execute(sql`update products set price_from_cents = ${price}, updated_at = now() where id = ${r.id}`);
    await db.execute(sql`update variants set price_cents = ${price}, updated_at = now() where id = ${r.vid}`);
    const m = ((price - r.cost) / price * 100).toFixed(0);
    console.log(`   $${((r.price ?? 0) / 100).toFixed(2)} -> $${(price / 100).toFixed(2)}  (${m}%)  ${r.name}`);
  }
  process.exit(0);
})();
