import "../migrate/env";
import { db, sql } from "../src/index";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * One-time catalog-wide repricing to the evidence-based anchors (owner approved,
 * Nov 2026): proven sellers (10+ all-time sales) to $6.49, other selling packets
 * to the $4.99 floor. Raises only; bulk/large items (over $15) are left alone.
 *
 * Writes a full price backup CSV first so the change is reversible, then applies
 * two set-based updates.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/apply-repricing.ts
 */

const MARKET_FLOOR = 499;
const DEMAND_TARGET = 649;
const STRONG = 10;
const CEILING = 1500;

async function main() {
  // Affected rows + their new price, with current prices for the backup.
  const rows = (await db.execute(sql`
    select p.id, p.slug, p.name, v.id as variant_id,
      coalesce(p.price_from_cents, v.price_cents, 0)::int as old_price,
      v.price_cents::int as old_variant_price,
      coalesce(s.units,0)::int as units,
      case when coalesce(s.units,0) >= ${STRONG} then ${DEMAND_TARGET} else ${MARKET_FLOOR} end as new_price
    from products p
    join variants v on v.product_id = p.id
    left join (select product_id, sum(quantity) units from order_items group by product_id) s on s.product_id = p.id
    where p.enabled
      and coalesce(p.price_from_cents, v.price_cents, 0) between 1 and ${CEILING}
      and coalesce(s.units,0) > 0
      and (
        (coalesce(s.units,0) >= ${STRONG} and coalesce(p.price_from_cents, v.price_cents, 0) < ${DEMAND_TARGET})
        or (coalesce(s.units,0) < ${STRONG} and coalesce(p.price_from_cents, v.price_cents, 0) < ${MARKET_FLOOR})
      )
  `)) as unknown as {
    id: string; slug: string; name: string; variant_id: string;
    old_price: number; old_variant_price: number; units: number; new_price: number;
  }[];

  if (rows.length === 0) {
    console.log("Nothing to reprice.");
    process.exit(0);
  }

  // Backup CSV (reversible: re-apply old_price to revert).
  const header = "product_id,slug,name,units,old_price_cents,old_variant_price_cents,new_price_cents,tier";
  const esc = (s: string) => `"${(s ?? "").replace(/"/g, '""')}"`;
  const lines = rows.map((r) =>
    [r.id, r.slug, esc(r.name), r.units, r.old_price, r.old_variant_price, r.new_price,
     r.units >= STRONG ? "proven" : "floor"].join(","),
  );
  const backupPath = join(process.env.HOME || ".", "Downloads", "wayland-price-backup.csv");
  writeFileSync(backupPath, [header, ...lines].join("\n"), "utf8");
  console.log(`Backed up ${rows.length} current prices to ${backupPath}`);

  const ids = rows.map((r) => sql`${r.id}::uuid`);
  const idList = sql.join(ids, sql`, `);

  // Apply: products.price_from_cents and all variants of the product.
  await db.execute(sql`
    update products as p
    set price_from_cents = (case when coalesce((
        select sum(quantity) from order_items oi where oi.product_id = p.id), 0) >= ${STRONG}
      then ${DEMAND_TARGET}::int else ${MARKET_FLOOR}::int end),
      updated_at = now()
    where p.id in (${idList})`);
  await db.execute(sql`
    update variants as v
    set price_cents = (case when coalesce((
        select sum(quantity) from order_items oi where oi.product_id = v.product_id), 0) >= ${STRONG}
      then ${DEMAND_TARGET}::int else ${MARKET_FLOOR}::int end),
      updated_at = now()
    where v.product_id in (${idList})`);

  const proven = rows.filter((r) => r.units >= STRONG).length;
  console.log(`Repriced ${rows.length} products (${proven} proven sellers to $6.49, ${rows.length - proven} to $4.99 floor).`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
