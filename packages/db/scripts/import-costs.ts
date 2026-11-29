import "../migrate/env";
import { db, schema } from "../src/index";
import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";

/**
 * Bulk-load unit economics from the cost sheet. Matches on SKU and loads:
 *   your_unit_cost_usd        -> variant.costCents   (cost on actual seeds incl. extras)
 *   advertised package size   -> variant.seedCount   (the count we SHOW customers, not
 *                                                      the actual-with-extras "+" count)
 *   Supplier                  -> product.supplier
 *   URL                       -> product.supplierUrl (reorder link)
 *
 *   pnpm --filter @wayland/db exec tsx scripts/import-costs.ts <path-to.csv>
 *
 * Delimiter (tab or comma) is auto-detected; quoted fields are handled.
 */

function parseLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: import-costs.ts <path-to-csv>");
  const raw = readFileSync(path, "utf8").replace(/\r/g, "");
  const lines = raw.split("\n").filter((l) => l.trim());
  const delim = (lines[0].match(/\t/) ? "\t" : ",");
  const header = parseLine(lines[0], delim).map((h) => h.toLowerCase());

  const find = (...names: string[]) => {
    for (const n of names) {
      const i = header.findIndex((h) => h === n || h.includes(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const iSku = find("sku");
  const iCost = find("your_unit_cost_usd", "unit_cost", "cost_usd");
  // Customer-facing seed count: the LISTED size we advertise (not the actual-with-extras count).
  const iSeeds = find("listed packet size", "listed size", "listed", "advertised packet size", "advertised");
  const iSupplier = find("supplier");
  const iUrl = find("url");
  if (iSku < 0 || iCost < 0) throw new Error(`Could not find sku/cost columns. Header: ${header.join("|")}`);

  const dollars = (s: string) => {
    const n = parseFloat((s || "").replace(/[$,]/g, ""));
    return Number.isFinite(n) ? n : null;
  };

  let matched = 0, unmatched = 0, costSet = 0, urlSet = 0;
  for (let r = 1; r < lines.length; r++) {
    const cols = parseLine(lines[r], delim);
    const sku = cols[iSku]?.trim();
    if (!sku) continue;
    const v = await db.query.variants.findFirst({ where: eq(schema.variants.sku, sku), columns: { id: true, productId: true } });
    if (!v) { unmatched++; continue; }
    matched++;

    const vset: Record<string, unknown> = {};
    const cost = iCost >= 0 ? dollars(cols[iCost]) : null;
    if (cost != null) { vset.costCents = Math.round(cost * 100); costSet++; }
    const seeds = iSeeds >= 0 ? parseInt((cols[iSeeds] || "").replace(/[^0-9]/g, ""), 10) : NaN;
    if (!Number.isNaN(seeds) && seeds > 0) vset.seedCount = seeds;
    if (Object.keys(vset).length) await db.update(schema.variants).set({ ...vset, updatedAt: new Date() }).where(eq(schema.variants.id, v.id));

    const pset: Record<string, unknown> = {};
    const sup = iSupplier >= 0 ? cols[iSupplier]?.trim() : "";
    if (sup) pset.supplier = sup;
    const url = iUrl >= 0 ? cols[iUrl]?.trim() : "";
    if (url && /^https?:\/\//i.test(url)) { pset.supplierUrl = url; urlSet++; }
    if (Object.keys(pset).length) await db.update(schema.products).set({ ...pset, updatedAt: new Date() }).where(eq(schema.products.id, v.productId));
  }
  console.log(`matched ${matched} SKUs (${unmatched} unmatched); costs set ${costSet}; reorder URLs set ${urlSet}.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
