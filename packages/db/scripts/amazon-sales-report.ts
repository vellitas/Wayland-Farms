import "../migrate/env";
import { db, sql } from "../src/index";
import { execSync } from "child_process";
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

/**
 * Cumulative Amazon sales analysis. Reads every Amazon "All Orders" flat file
 * (tab-delimited .txt) in the data dir, dedups by order-item-id (months overlap
 * at boundaries), and joins to the current Category Listings Report + our COGS.
 *
 * Usage: pnpm --filter @wayland/db exec tsx scripts/amazon-sales-report.ts
 *   DATA_DIR  default /Users/svshearer/Downloads/amazon-sales
 *   LISTINGS  default newest Category+Listings+Report_*.xlsm in ~/Downloads
 * Drop new monthly exports into DATA_DIR and re-run; outputs land in ~/Downloads.
 */
const HOME = process.env.HOME!;
const DATA_DIR = process.env.DATA_DIR || join(HOME, "Downloads/amazon-sales");
const DOWNLOADS = join(HOME, "Downloads");
const CUTOFF = "2023-01-01"; // ignore ancient history (e.g. a 2016 sample) in sales totals
// REFERRAL 15% is the flat Home/Lawn-&-Garden rate; some categories give 8% at/under
// $10 (verify per listing). FBA_FEE uses the 2026 Low-Price FBA small-standard rate
// (~$2.77, auto-applied when the all-in price is <= $10) rather than the standard fee.
const REFERRAL = 0.15, FBA_FEE = 2.77;
// Real FBM economics (US), measured Jul-Aug 2026. Buyer pays SHIP_COLLECTED on top
// of the item; seller pays US_LABEL for the tracked Buy Shipping label; Amazon takes
// the referral on item + shipping. Canada FBM is paused (unprofitable at any sane rate).
const SHIP_COLLECTED = 5.68; // current domestic standard charge; raising it lifts FBM further
const US_LABEL = 6.02; // avg tracked Ground Advantage label for a seed packet

function findListings(): string {
  if (process.env.LISTINGS) return process.env.LISTINGS;
  const c = readdirSync(DOWNLOADS).filter((f) => /Category.*Listings.*Report.*\.xlsm$/i.test(f)).sort();
  if (!c.length) throw new Error("No Category Listings Report .xlsm in ~/Downloads");
  return join(DOWNLOADS, c[c.length - 1]!);
}
function sheetRows(p: string, sheet: string): string[][] {
  const dir = mkdtempSync(join(tmpdir(), "cat-"));
  execSync(`unzip -o -q "${p}" -d "${dir}"`);
  const ss = readFileSync(join(dir, "xl/sharedStrings.xml"), "utf8"); const strings: string[] = [];
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) { const parts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]); strings.push(parts.join("").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))); }
  const s = readFileSync(join(dir, `xl/worksheets/${sheet}`), "utf8");
  const colOf = (r: string) => { const m = r.match(/^([A-Z]+)/)![1]; let n = 0; for (const ch of m) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const rows: string[][] = [];
  for (const rm of s.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) { const cells: string[] = []; for (const cm of rm[1].matchAll(/<c[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) { const col = colOf(cm[1]); const isStr = /t="s"/.test(cm[2]); const v = (cm[3].match(/<v>([\s\S]*?)<\/v>/) || [])[1]; cells[col] = v == null ? "" : (isStr ? strings[Number(v)] : v); } rows.push(cells); }
  return rows;
}
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\(red\)/g, " ").replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(seeds?|seed|organic|heirloom|non|gmo|untreated|wayland|chiles|chile|chili|pepper|peppers|grown|in|ships?|the|usa|us|and|a|of|variety|pack|\d+)\b/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
const csv = (rows: string[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");

async function main() {
  type Agg = { sku: string; asin: string; title: string; units: number; rev: number; fba: number; fbm: number };
  const bySku = new Map<string, Agg>(); const seen = new Set<string>();
  const soldAny = new Set<string>(); // any SKU shipped in any currency (for delist decisions)
  let totUnits = 0, totRev = 0, cancelled = 0, minD = "9999", maxD = "0";
  let cadUnits = 0, cadRev = 0; // Canada marketplace, reported separately (listings prices are USD)
  for (const f of readdirSync(DATA_DIR).filter((x) => x.endsWith(".txt") || x.endsWith(".tsv"))) {
    const lines = readFileSync(join(DATA_DIR, f), "utf8").split(/\r?\n/);
    if (!/amazon-order-id/.test(lines[0] ?? "")) continue;
    for (const line of lines.slice(1)) {
      if (!line) continue; const c = line.split("\t");
      const date = (c[2] ?? "").slice(0, 10); if (date < CUTOFF) continue;
      // All "Shipped*" variants are real sales (Shipped, Shipped - Delivered to Buyer,
      // Shipped - Picked Up). Cancelled/Pending are not.
      const status = c[4] ?? ""; if (!status.startsWith("Shipped")) { if (status === "Cancelled") cancelled++; continue; }
      const itemId = (c[34] ?? "").trim(); if (itemId && seen.has(itemId)) continue; if (itemId) seen.add(itemId);
      const sku = (c[11] ?? "").trim(); if (!sku) continue;
      soldAny.add(sku);
      const qty = parseInt(c[14] || "0", 10) || 0; const price = parseFloat(c[16] || "0") || 0;
      const fba = /amazon/i.test(c[5] ?? "");
      // Keep CAD out of the USD margin/reprice math; count it for a summary note. Blank
      // currency on an Amazon.com row is treated as USD.
      const cur = (c[15] ?? "").trim().toUpperCase();
      if (cur === "CAD" || /amazon\.ca/i.test(c[6] ?? "")) { cadUnits += qty; cadRev += price; continue; }
      const e = bySku.get(sku) ?? { sku, asin: (c[12] ?? "").trim(), title: (c[10] ?? "").trim(), units: 0, rev: 0, fba: 0, fbm: 0 };
      e.units += qty; e.rev += price; if (fba) e.fba += qty; else e.fbm += qty; if (!e.asin) e.asin = (c[12] ?? "").trim();
      bySku.set(sku, e); totUnits += qty; totRev += price; if (date < minD) minD = date; if (date > maxD) maxD = date;
    }
  }

  const lrows = sheetRows(findListings(), "sheet5.xml").slice(6);
  const listing = new Map<string, { price: number; qty: string; channel: string; status: string; title: string }>();
  for (const r of lrows) { const sku = (r[2] ?? "").trim(); if (!sku) continue; listing.set(sku, { price: parseFloat(r[269] ?? "") || 0, qty: (r[265] ?? "").trim(), channel: /amazon/i.test(r[264] ?? "") ? "FBA" : /merchant/i.test(r[264] ?? "") ? "FBM" : "", status: (r[0] ?? "").trim(), title: (r[1] ?? "").trim() }); }

  const prods = (await db.execute(sql`select p.name, v.cost_cents from products p join variants v on v.product_id=p.id`)) as any[];
  const cogs = new Map<string, number>(); for (const p of prods) if (p.cost_cents != null) cogs.set(norm(p.name), p.cost_cents / 100);

  const spanDays = Math.max(1, (Date.parse(maxD) - Date.parse(minD)) / 86400000);
  const annualize = 365 / spanDays;
  const list = [...bySku.values()].sort((a, b) => b.units - a.units);

  // Per-SKU cumulative report
  const out: string[][] = [["SKU", "ASIN", "Title", "Units", "FBA", "FBM", "Revenue", "AvgUnit$", "ListingPrice", "ListingChannel", "ListingStock", "COGS", "FBA_Net/u", "FBM_Net/u", "BestChannel", "Note"]];
  for (const s of list) {
    const l = listing.get(s.sku); const avg = s.rev / s.units; const cost = cogs.get(norm(s.title));
    // Net to seller per unit at the current listing price. FBA: no buyer-paid shipping
    // (Prime), minus referral + FBA fee. FBM: buyer pays SHIP_COLLECTED on top, seller
    // pays US_LABEL, referral applies to item + shipping. Single-item order assumed.
    const fbaNet = l && l.price > 0 ? l.price * (1 - REFERRAL) - FBA_FEE - (cost ?? 0) : null;
    const fbmNet = l && l.price > 0 ? (l.price + SHIP_COLLECTED) * (1 - REFERRAL) - US_LABEL - (cost ?? 0) : null;
    const best = fbaNet != null && fbmNet != null ? (fbmNet >= fbaNet ? "FBM" : "FBA") : "";
    const note = !l ? "sold but not in current listings" : (fbaNet != null && fbmNet != null && Math.max(fbaNet, fbmNet) < 1 ? "thin margin both channels" : "");
    out.push([s.sku, s.asin, s.title, String(s.units), String(s.fba), String(s.fbm), s.rev.toFixed(2), avg.toFixed(2), l ? l.price.toFixed(2) : "", l?.channel ?? "", l?.qty ?? "", cost != null ? cost.toFixed(2) : "", fbaNet != null ? fbaNet.toFixed(2) : "", fbmNet != null ? fbmNet.toFixed(2) : "", best, note]);
  }
  writeFileSync(join(DOWNLOADS, "amazon-sales-cumulative.csv"), csv(out));

  // FBM reprice worklist: group by product; proven price = best FBA listing price that actually sold.
  const groups = new Map<string, Agg[]>();
  for (const s of list) { const k = norm(s.title); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(s); }
  const rep: string[][] = [["FBM_SKU", "Title", "CurrentFBM$", "ProvenFBA$", "Suggested$", "FBM_Units", "Est_Annual_Uplift$", "FBA_SKU_ref"]];
  let totalUplift = 0;
  for (const [, grp] of groups) {
    const fbaSellers = grp.filter((s) => s.fba > 0 && listing.get(s.sku)?.price);
    if (!fbaSellers.length) continue;
    const bestFba = fbaSellers.sort((a, b) => (listing.get(b.sku)!.price) - (listing.get(a.sku)!.price))[0]!;
    const provenFba = listing.get(bestFba.sku)!.price;
    for (const s of grp) {
      const l = listing.get(s.sku); if (!l || l.channel !== "FBM" || !l.price) continue;
      if (l.price < provenFba - 0.5 && s.fbm > 0) {
        const uplift = s.fbm * (provenFba - l.price) * annualize; totalUplift += uplift;
        rep.push([s.sku, s.title.slice(0, 50), l.price.toFixed(2), provenFba.toFixed(2), provenFba.toFixed(2), String(s.fbm), uplift.toFixed(0), bestFba.sku]);
      }
    }
  }
  rep.sort((a, b) => (parseFloat(b[6] || "0")) - (parseFloat(a[6] || "0")));
  writeFileSync(join(DOWNLOADS, "fbm-reprice.csv"), csv(rep));

  // Amazon price-update feed: minimal sku + price partial update (paste into the
  // Seller Central Price & Quantity / inventory loader template, or upload as-is).
  const feed = [["sku", "price"], ...rep.slice(1).map((r) => [r[0]!, r[4]!])];
  writeFileSync(join(DOWNLOADS, "fbm-reprice-feed.tsv"), feed.map((r) => r.join("\t")).join("\n"));

  // Delist candidates: current listings whose SKU never shipped (any currency) in
  // the window. Split by stock so no-stock dead listings (safe to close) are distinct.
  const del: string[][] = [["SKU", "Title", "Channel", "Status", "Stock", "Bucket"]];
  let delNoStock = 0, delStock = 0;
  const chan = { "FBA/no-stock": 0, "FBA/stock": 0, "FBM/no-stock": 0, "FBM/stock": 0 } as Record<string, number>;
  for (const [sku, l] of listing) {
    if (soldAny.has(sku)) continue;
    const q = parseInt(l.qty || "0", 10) || 0;
    const bucket = q > 0 ? "has stock - review/liquidate" : "no stock - safe to delist";
    if (q > 0) delStock++; else delNoStock++;
    const key = `${l.channel || "?"}/${q > 0 ? "stock" : "no-stock"}`; if (key in chan) chan[key]!++;
    del.push([sku, l.title, l.channel, l.status, l.qty, bucket]);
  }
  del.sort((a, b) => a[5]!.localeCompare(b[5]!) || a[1]!.localeCompare(b[1]!));
  writeFileSync(join(DOWNLOADS, "delist-candidates.csv"), csv(del));

  console.log(`Window ${minD} -> ${maxD} (${Math.round(spanDays)} days, x${annualize.toFixed(2)} to annualize)`);
  console.log(`Shipped (USD): ${totUnits} units, $${totRev.toFixed(2)} | ${list.length} SKUs | FBA ${list.reduce((s, x) => s + x.fba, 0)} / FBM ${list.reduce((s, x) => s + x.fbm, 0)} | cancelled excl ${cancelled}`);
  if (cadUnits) console.log(`Canada (CAD, separate, now paused): ${cadUnits} units, CA$${cadRev.toFixed(2)}`);
  console.log(`FBM econ: +$${SHIP_COLLECTED} ship collected, -$${US_LABEL} label, referral on item+ship. (FBA fee $${FBA_FEE})`);
  console.log(`Not in current listings: ${list.filter((s) => !listing.get(s.sku)).length}`);
  console.log(`\nFBM reprice candidates: ${rep.length - 1} listings, est annual uplift $${totalUplift.toFixed(0)}`);
  console.log(`Top 12 reprice wins:`);
  for (const r of rep.slice(1, 13)) console.log(`  ${r[0].padEnd(17)} $${r[2]}->$${r[4]}  ${r[5]}u  +$${r[6]}/yr  ${r[1]}`);
  console.log(`\nDelist candidates (zero sales in window): ${delNoStock} no-stock (safe) + ${delStock} with-stock = ${delNoStock + delStock} of ${listing.size} listings`);
  console.log(`  by channel: FBA ${chan["FBA/no-stock"]} no-stock / ${chan["FBA/stock"]} stock (clean signal) | FBM ${chan["FBM/no-stock"]} no-stock / ${chan["FBM/stock"]} stock (vacation-confounded)`);
  console.log(`\nWrote amazon-sales-cumulative.csv + fbm-reprice.csv + fbm-reprice-feed.tsv + delist-candidates.csv to ~/Downloads`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
