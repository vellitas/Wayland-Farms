import "../migrate/env";
import { db, sql } from "../src/index";

/**
 * Rebuild vendor_offerings -> products links as EXACT-cultivar only. The earlier
 * one-click "species proxy" linking attached wrong cultivars (e.g. True Leaf
 * "Small Red Chili" onto the Datil Hot Pepper product), which made the buy plan
 * name a vendor that doesn't carry the variety. Ordering must buy the right
 * cultivar, so: unlink anything whose variety key doesn't equal its product's key,
 * and (re)link offerings that DO match a unique product. The key now also strips
 * "certified/untreated/treated/bulk" so "Datil Hot Pepper (Certified Organic)"
 * matches the "Datil Hot Pepper" product.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/relink-exact.ts [--apply]
 */

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|certified|untreated|treated|bulk|f1|hybrid|op|hot|sweet|the|a|mix)\b/g, " ")
    .replace(/\s+/g, " ").trim();
const linkKey = (s: string) => norm(s).split(" ").filter(Boolean).sort().join(" ");

async function main() {
  const apply = process.argv.includes("--apply");

  const prods = (await db.execute(sql`select id, name from products where enabled = true`)) as unknown as { id: string; name: string }[];
  const keyToProduct = new Map<string, string | null>(); // null = ambiguous
  const nameById = new Map<string, string>();
  for (const p of prods) {
    nameById.set(p.id, p.name);
    const k = linkKey(p.name);
    if (!k) continue;
    if (keyToProduct.has(k)) { if (keyToProduct.get(k) !== p.id) keyToProduct.set(k, null); }
    else keyToProduct.set(k, p.id);
  }

  const offs = (await db.execute(sql`
    select o.id, o.variety, o.product_id, ven.name vendor from vendor_offerings o
    join vendors ven on ven.id = o.vendor_id`)) as unknown as { id: string; variety: string; product_id: string | null; vendor: string }[];

  let unlinked = 0, relinked = 0, linked = 0;
  const samples: string[] = [];
  for (const o of offs) {
    const desired = keyToProduct.get(linkKey(o.variety)) ?? null; // null = no unique exact product
    if (desired === o.product_id) continue;

    if (o.product_id && !desired) {
      unlinked++;
      if (samples.length < 25) samples.push(`UNLINK  ${o.vendor} "${o.variety}"  (was -> ${nameById.get(o.product_id) ?? o.product_id})`);
      if (apply) await db.execute(sql`update vendor_offerings set product_id = null, updated_at = now() where id = ${o.id}`);
    } else if (desired && o.product_id && desired !== o.product_id) {
      relinked++;
      if (samples.length < 25) samples.push(`RELINK  ${o.vendor} "${o.variety}"  ${nameById.get(o.product_id) ?? "?"} -> ${nameById.get(desired)}`);
      if (apply) await db.execute(sql`update vendor_offerings set product_id = ${desired}, updated_at = now() where id = ${o.id}`);
    } else if (desired && !o.product_id) {
      linked++;
      if (samples.length < 25) samples.push(`LINK    ${o.vendor} "${o.variety}"  -> ${nameById.get(desired)}`);
      if (apply) await db.execute(sql`update vendor_offerings set product_id = ${desired}, updated_at = now() where id = ${o.id}`);
    }
  }

  for (const s of samples) console.log("  " + s);
  console.log(`${apply ? "APPLIED" : "DRY RUN"}: ${unlinked} proxy/stale unlinked, ${relinked} relinked, ${linked} newly linked (exact only).`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
