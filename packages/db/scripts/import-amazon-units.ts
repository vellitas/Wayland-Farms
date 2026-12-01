import "../migrate/env";
import { db, schema, eq, sql } from "../src/index";
import { readFileSync } from "node:fs";

/**
 * Import mapped Amazon units (FBA + FBM) onto products.amazonUnits. Input is the
 * reviewed mapping CSV with columns: sku, amazon_units (one row per matched site
 * SKU). Resolves each SKU to its product and accumulates, so several Amazon
 * listings or variants rolling up to one product sum correctly. Resets all
 * products to 0 first so re-running reflects the file exactly.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/import-amazon-units.ts <mapping.csv>
 */

function parseLine(line: string): string[] {
  const out: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: import-amazon-units.ts <mapping.csv with sku,amazon_units>");
  const lines = readFileSync(path, "utf8").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const header = parseLine(lines[0]).map((h) => h.toLowerCase());
  const iSku = header.indexOf("sku");
  const iUnits = header.findIndex((h) => h.includes("amazon_units") || h === "amazon units");
  if (iSku < 0 || iUnits < 0) throw new Error(`Need sku and amazon_units columns. Got: ${header.join("|")}`);

  // Accumulate per product_id.
  const perProduct = new Map<string, number>();
  let unmatched = 0;
  for (let r = 1; r < lines.length; r++) {
    const cols = parseLine(lines[r]);
    const sku = cols[iSku];
    const units = parseInt((cols[iUnits] || "").replace(/[^0-9-]/g, ""), 10);
    if (!sku || Number.isNaN(units) || units <= 0) continue;
    const v = await db.query.variants.findFirst({ where: eq(schema.variants.sku, sku), columns: { productId: true } });
    if (!v) { unmatched++; continue; }
    perProduct.set(v.productId, (perProduct.get(v.productId) ?? 0) + units);
  }

  // Reset, then write the file's totals.
  await db.update(schema.products).set({ amazonUnits: 0 });
  for (const [productId, units] of perProduct) {
    await db.update(schema.products).set({ amazonUnits: units, updatedAt: new Date() }).where(eq(schema.products.id, productId));
  }
  const total = [...perProduct.values()].reduce((s, n) => s + n, 0);
  console.log(`Set amazonUnits on ${perProduct.size} products (${total} units). ${unmatched} SKUs not found.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
