import "../migrate/env";
import { db, sql } from "../src/index";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Second repricing pass, after Amazon units were imported. The first pass used
 * website sales only, so products that sold mainly on Amazon were left at the
 * $4.99 floor. Now that total demand (website + Amazon FBA/FBM) is known, promote
 * packets currently at the floor whose combined units clear the proven-seller
 * bar to the $6.49 demand price. Owner-approved repricing; raises only.
 *
 * Writes its own backup file so the original pre-repricing backup is preserved.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/promote-proven-sellers.ts
 */

const FLOOR = 499;
const DEMAND = 649;
const STRONG = 10;

async function main() {
  const rows = (await db.execute(sql`
    select p.id, p.slug, p.name,
      coalesce(p.price_from_cents, v.price_cents, 0)::int old_price,
      (coalesce((select sum(quantity) from order_items oi where oi.product_id = p.id),0) + coalesce(p.amazon_units,0))::int total_units,
      coalesce(p.amazon_units,0)::int amazon_units
    from products p join variants v on v.product_id = p.id
    where p.enabled
      and coalesce(p.price_from_cents, v.price_cents, 0) = ${FLOOR}
      and (coalesce((select sum(quantity) from order_items oi where oi.product_id = p.id),0) + coalesce(p.amazon_units,0)) >= ${STRONG}
  `)) as unknown as { id: string; slug: string; name: string; old_price: number; total_units: number; amazon_units: number }[];

  if (rows.length === 0) { console.log("No floor-priced products are newly proven. Nothing to promote."); process.exit(0); }

  const esc = (s: string) => `"${(s ?? "").replace(/"/g, '""')}"`;
  const lines = ["product_id,slug,name,old_price_cents,new_price_cents,total_units,amazon_units"];
  for (const r of rows) lines.push([r.id, r.slug, esc(r.name), r.old_price, DEMAND, r.total_units, r.amazon_units].join(","));
  const backup = join(process.env.HOME || ".", "Downloads", "wayland-price-backup-amazon.csv");
  writeFileSync(backup, lines.join("\n"), "utf8");
  console.log(`Backed up ${rows.length} prices to ${backup}`);

  const ids = rows.map((r) => sql`${r.id}::uuid`);
  const idList = sql.join(ids, sql`, `);
  await db.execute(sql`update products set price_from_cents = ${DEMAND}, updated_at = now() where id in (${idList})`);
  await db.execute(sql`update variants set price_cents = ${DEMAND}, updated_at = now() where product_id in (${idList})`);
  console.log(`Promoted ${rows.length} proven Amazon sellers from $4.99 to $6.49.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
