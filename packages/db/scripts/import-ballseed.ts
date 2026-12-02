import "../migrate/env";
import { db, schema, eq, and, sql } from "../src/index";
import { execSync } from "child_process";
import { readFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

/**
 * Import a Ball Seed (Webtrack) product-search export (.xlsx) into vendor_offerings.
 * Ball is bulk wholesale: the Price column is per 1,000 seeds (flat across the pack
 * sizes 1H=100, 1K=1,000, 5K=5,000), so we store one "1,000 seeds" offering per
 * variety at that price. Description like "VF Pepper Greek Pepperoncini" or
 * "Orn Pepper Black Pearl"; crop inferred from it.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/import-ballseed.ts <file1.xlsx> [file2.xlsx ...]
 */

function rowsOf(xlsxPath: string): string[][] {
  const dir = mkdtempSync(join(tmpdir(), "ballseed-"));
  execSync(`unzip -o -q "${xlsxPath}" -d "${dir}"`);
  const ss = readFileSync(join(dir, "xl/sharedStrings.xml"), "utf8");
  const strings: string[] = [];
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    const parts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]);
    strings.push(parts.join("").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))));
  }
  const sheet = readFileSync(join(dir, "xl/worksheets/sheet1.xml"), "utf8");
  const colOf = (r: string) => { const m = r.match(/^([A-Z]+)/)![1]; let n = 0; for (const ch of m) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cm of rm[2].matchAll(/<c[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) {
      const col = colOf(cm[1]); const isStr = /t="s"/.test(cm[2]); const v = (cm[3].match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      cells[col] = v == null ? "" : (isStr ? strings[Number(v)] : v);
    }
    rows.push(cells);
  }
  return rows;
}

// Ball descriptions lead with a line/crop prefix: "VF Pepper ...", "Orn Pepper ...",
// "VF Tomato ...", "HE ..." (herb line), or a flower genus ("Pet ...", "Portulaca ...").
// Classify on the PREFIX, not a substring (else "Peppermint" matches pepper).
function classify(desc: string): { crop: string; variety: string } {
  const d = desc.trim();
  if (/^(vf\s+)?(orn\s+)?pepper\b/i.test(d)) return { crop: "pepper", variety: d.replace(/^(vf\s+)?(orn\s+)?pepper\s+/i, "").trim() };
  if (/^(vf\s+)?tomato\b/i.test(d)) return { crop: "tomato", variety: d.replace(/^(vf\s+)?tomato\s+/i, "").trim() };
  if (/^(vf\s+)?he\b/i.test(d)) return { crop: "herb", variety: d.replace(/^(vf\s+)?he\s+/i, "").trim() };
  return { crop: "flower", variety: d.replace(/^(vf\s+)?pet\s+/i, "").trim() };
}

async function main() {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error("Usage: import-ballseed.ts <file1.xlsx> [file2.xlsx ...]");
  let vendor = await db.query.vendors.findFirst({ where: eq(schema.vendors.name, "Ball Seed"), columns: { id: true } });
  if (!vendor) {
    await db.insert(schema.vendors).values({ name: "Ball Seed", url: "https://www.ballseed.com/", preferenceRank: 55, notes: "Webtrack wholesale portal; bulk only; price is per 1,000 seeds (1H=100, 1K=1,000, 5K=5,000). Import exports via scripts/import-ballseed.ts." } as typeof schema.vendors.$inferInsert);
    vendor = await db.query.vendors.findFirst({ where: eq(schema.vendors.name, "Ball Seed"), columns: { id: true } });
    console.log("Created Ball Seed vendor");
  }
  const vid = vendor!.id;

  // Aggregate per variety across all files (same per-1000 price across its rows).
  const agg = new Map<string, { variety: string; crop: string; price: number; organic: boolean; inStock: boolean }>();
  for (const f of files) {
    const rows = rowsOf(f);
    for (const r of rows.slice(1)) {
      const desc = String(r[0] || "").trim(); if (!desc) continue;
      const price = parseFloat(String(r[8] || "").replace(/[^0-9.]/g, "")); if (!(price > 0)) continue;
      const avail = parseInt(String(r[5] || "").replace(/[^0-9]/g, ""), 10);
      const notes = String(r[7] || "");
      const { crop, variety } = classify(desc);
      const organic = /\borg\b|organic/i.test(desc);
      const inStock = (Number.isFinite(avail) && avail > 0) || /more available/i.test(notes);
      const key = `${crop}|${variety}`;
      const prev = agg.get(key);
      if (!prev) agg.set(key, { variety, crop, price, organic, inStock });
      else { prev.inStock = prev.inStock || inStock; prev.price = Math.min(prev.price, price); }
    }
  }

  let added = 0, updated = 0;
  for (const { variety, crop, price, organic, inStock } of agg.values()) {
    const packLabel = "1,000 seeds";
    const ex = await db.query.vendorOfferings.findFirst({ where: and(eq(schema.vendorOfferings.vendorId, vid), eq(schema.vendorOfferings.variety, variety), eq(schema.vendorOfferings.packLabel, packLabel)), columns: { id: true } });
    const row = { vendorId: vid, variety, crop, url: "https://www.ballseed.com/", packLabel, seedCount: 1000, weightGrams: null, seedsPerGram: null, priceCents: Math.round(price * 100), untreated: true, organic, inStock, lastCheckedAt: new Date() };
    if (ex) { await db.update(schema.vendorOfferings).set({ priceCents: row.priceCents, inStock, updatedAt: new Date(), lastCheckedAt: new Date() }).where(eq(schema.vendorOfferings.id, ex.id)); updated++; }
    else { await db.insert(schema.vendorOfferings).values(row); added++; }
  }
  const byCrop: Record<string, number> = {};
  for (const a of agg.values()) byCrop[a.crop] = (byCrop[a.crop] || 0) + 1;
  console.log(`Ball Seed: ${added} added, ${updated} updated. By crop: ${Object.entries(byCrop).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
