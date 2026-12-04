import "../migrate/env";
import { db, sql } from "../src/index";
import { execSync } from "child_process";
import { readFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

/**
 * Import an Amazon seed-category market report (.xlsx) into its OWN tables, kept
 * deliberately separate from our sales (order_items = Ecwid+site, products.amazon_units
 * = our Amazon). This is the "overall Amazon market" channel: a demand proxy (360-day
 * search clicks) for what sells in the category, used to spot high-volume varieties
 * worth stocking to fund the niche/biodiversity catalog, WITHOUT letting it outvote
 * our own customers. Dry run prints the top sellers + niches; --apply writes the tables.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/import-market-report.ts <report.xlsx> [--apply]
 */

const dec = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
const colOf = (r: string) => { const m = r.match(/^([A-Z]+)/)![1]; let n = 0; for (const ch of m) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

function rowsOf(xlsxPath: string, sheetFile: string): string[][] {
  const dir = mkdtempSync(join(tmpdir(), "market-"));
  execSync(`unzip -o -q "${xlsxPath}" -d "${dir}"`);
  let strings: string[] = [];
  try {
    const ss = readFileSync(join(dir, "xl/sharedStrings.xml"), "utf8");
    strings = [...ss.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => dec([...m[1].matchAll(/<(?:\w+:)?t[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((x) => x[1]).join("")));
  } catch { /* inline-string workbook, no shared table */ }
  const sheet = readFileSync(join(dir, `xl/worksheets/${sheetFile}`), "utf8");
  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<(?:\w+:)?row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const cells: string[] = [];
    for (const cm of rm[2].matchAll(/<(?:\w+:)?c[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/(?:\w+:)?c>/g)) {
      const col = colOf(cm[1]); const attrs = cm[2]; const inner = cm[3];
      let val = "";
      if (/t="inlineStr"/.test(attrs)) val = dec([...inner.matchAll(/<(?:\w+:)?t[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((x) => x[1]).join(""));
      else { const v = (inner.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/) || [])[1]; val = v == null ? "" : /t="s"/.test(attrs) ? (strings[Number(v)] ?? "") : dec(v); }
      cells[col] = val;
    }
    rows.push(cells);
  }
  return rows;
}

const num = (s: string | undefined) => { const n = parseFloat(String(s ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : null; };

async function main() {
  const file = process.argv.find((a) => a.endsWith(".xlsx"));
  const apply = process.argv.includes("--apply");
  if (!file) throw new Error("Usage: import-market-report.ts <report.xlsx> [--apply]");

  // Product data: A=category B=title C=asin D=brand G=clicks360 H=avgPrice90 K=rating L=bsr360
  const CATS = new Set(["Pepper", "Tomato", "Herb", "Flower", "Corn", "Bean"]);
  const pd = rowsOf(file, "sheet8.xml").slice(1).map((r) => ({
    category: (r[0] || "").trim(), title: (r[1] || "").trim(), asin: (r[2] || "").trim(), brand: (r[3] || "").trim(),
    clicks: Math.round(num(r[6]) ?? 0), price: num(r[7]), rating: num(r[10]), bsr: num(r[11]) != null ? Math.round(num(r[11])!) : null,
  })).filter((x) => x.asin && x.title && CATS.has(x.category));

  // Niche data: A=category B=niche F=volume360 I=growth90 J=unitsLow K=unitsHigh
  const nd = rowsOf(file, "sheet9.xml").slice(1).map((r) => ({
    category: (r[0] || "").trim(), niche: (r[1] || "").trim(), volume: num(r[5]) ?? 0,
    growth: num(r[8]), unitsLow: num(r[9]) != null ? Math.round(num(r[9])!) : null, unitsHigh: num(r[10]) != null ? Math.round(num(r[10])!) : null,
  })).filter((x) => x.niche && x.category);

  console.log(`Parsed ${pd.length} product rows, ${nd.length} niche rows.`);
  const cats = [...new Set(pd.map((p) => p.category))];
  for (const c of cats) {
    const top = pd.filter((p) => p.category === c).sort((a, b) => b.clicks - a.clicks).slice(0, 3);
    console.log(`\n[${c}] top by 360d clicks:`);
    for (const t of top) console.log(`   ${String(t.clicks).padStart(7)} clicks  $${t.price ?? "?"}  ${t.brand} | ${t.title.slice(0, 70)}`);
  }
  console.log(`\nTop niches by search volume:`);
  for (const n of nd.slice().sort((a, b) => b.volume - a.volume).slice(0, 12)) console.log(`   ${String(n.volume).padStart(8)}  ${n.growth != null ? (n.growth * 100).toFixed(0) + "%" : "?"}  [${n.category}] ${n.niche}`);

  if (!apply) { console.log("\n(dry run; pass --apply to write market_products + market_niches)"); process.exit(0); }

  await db.execute(sql`create table if not exists market_products (
    id uuid primary key default gen_random_uuid(), category text not null, title text not null, asin text not null,
    brand text, clicks_360 int not null default 0, avg_price numeric, rating numeric, bsr int, imported_at timestamptz not null default now())`);
  await db.execute(sql`create table if not exists market_niches (
    id uuid primary key default gen_random_uuid(), category text not null, niche text not null, search_volume_360 int not null default 0,
    growth_90 numeric, units_low int, units_high int, imported_at timestamptz not null default now())`);
  await db.execute(sql`truncate market_products`);
  await db.execute(sql`truncate market_niches`);

  for (let i = 0; i < pd.length; i += 500) {
    const batch = pd.slice(i, i + 500);
    await db.execute(sql`insert into market_products (category, title, asin, brand, clicks_360, avg_price, rating, bsr) values ${sql.join(batch.map((p) => sql`(${p.category}, ${p.title}, ${p.asin}, ${p.brand}, ${p.clicks}, ${p.price}, ${p.rating}, ${p.bsr})`), sql`, `)}`);
  }
  for (let i = 0; i < nd.length; i += 500) {
    const batch = nd.slice(i, i + 500);
    await db.execute(sql`insert into market_niches (category, niche, search_volume_360, growth_90, units_low, units_high) values ${sql.join(batch.map((n) => sql`(${n.category}, ${n.niche}, ${n.volume}, ${n.growth}, ${n.unitsLow}, ${n.unitsHigh})`), sql`, `)}`);
  }
  console.log(`\nAPPLIED: wrote ${pd.length} market_products, ${nd.length} market_niches.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
