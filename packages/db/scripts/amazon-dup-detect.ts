/**
 * Detect duplicate Amazon listings: same product listed more than once in the SAME
 * fulfillment channel. Keeps one per channel (so a legit FBA + FBM pair is preserved),
 * picks the keeper by units sold then stock, proposes the rest to close. Review-only:
 * writes amazon-duplicates.md (proposal) + amazon-dup-close.csv (SKUs to close).
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-dup-detect.ts
 */
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
const DL = join(process.env.HOME!, "Downloads");
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\(red\)/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\b(seeds?|seed|organic|heirloom|non|gmo|untreated|wayland|chiles|chile|chili|pepper|peppers|grown|in|ships?|the|usa|us|and|a|of|variety|pack|\d+)\b/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
function parseCsv(t: string): string[][] { const R: string[][] = []; let r: string[] = [], c = "", q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ",") { r.push(c); c = ""; } else if (ch === "\n" || ch === "\r") { if (c !== "" || r.length) { r.push(c); R.push(r); r = []; c = ""; } if (ch === "\r" && t[i + 1] === "\n") i++; } else c += ch; } if (c !== "" || r.length) { r.push(c); R.push(r); } return R; }

type L = { sku: string; title: string; channel: "FBA" | "FBM"; qty: number; units: number };
const al = readFileSync(join(DL, "Active+Listings+Report_12-09-2026.txt"), "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
const closed = new Set(parseCsv(readFileSync(join(DL, "amazon-close-now-skus.csv"), "utf8")).slice(1).map((r) => r[0]).filter(Boolean));
const sales = new Map<string, number>();
for (const r of parseCsv(readFileSync(join(DL, "amazon-sales-cumulative.csv"), "utf8")).slice(1)) if (r[0]) sales.set(r[0], parseInt(r[3] || "0", 10) || 0);

const groups = new Map<string, L[]>();
for (const line of al.slice(1)) {
  const c = line.split("\t"); const sku = (c[3] ?? "").trim(); if (!sku || closed.has(sku)) continue;
  const title = decode((c[0] ?? "").trim()); const key = norm(title); if (!key) continue;
  const l: L = { sku, title, channel: /amazon/i.test(c[26] ?? "") ? "FBA" : "FBM", qty: parseInt(c[5] || "0", 10) || 0, units: sales.get(sku) ?? 0 };
  const a = groups.get(key) ?? []; a.push(l); groups.set(key, a);
}

let md = "# Amazon duplicate-listing cleanup (proposal)\n\nSame product listed more than once in the same fulfillment channel. Keeper = most units sold, then most stock. A legit FBA + FBM pair is kept (not a duplicate). Review before closing.\n\n";
const closeRows: string[][] = [["SKU", "Channel", "Units", "Stock", "Variety", "KeeperSKU"]];
let dupGroups = 0, toClose = 0;
// True duplicates share the same size signature, so 4/8/16 oz variants are NOT merged.
const sizeSig = (t: string) => (t.toLowerCase().match(/\d+\s*(oz|ounces?|lbs?|pounds?|grams?|kg|seeds?|ct|pcs|count|pack)/g) || []).map((s) => s.replace(/\s+/g, "")).sort().join(",");
for (const [, arr] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
  const dupSets: { chan: string; list: L[] }[] = [];
  for (const chan of ["FBA", "FBM"] as const) {
    const bySize = new Map<string, L[]>();
    for (const l of arr.filter((x) => x.channel === chan)) { const k = sizeSig(l.title); const a = bySize.get(k) ?? []; a.push(l); bySize.set(k, a); }
    for (const [, v] of bySize) if (v.length > 1) dupSets.push({ chan, list: v });
  }
  if (!dupSets.length) continue;
  dupGroups++;
  md += `### ${arr[0]!.title}\n`;
  for (const { chan, list } of dupSets) {
    list.sort((a, b) => b.units - a.units || b.qty - a.qty);
    const keeper = list[0]!;
    md += `- ${chan}: **keep \`${keeper.sku}\`** (${keeper.units}u sold, ${keeper.qty} stock)\n`;
    for (const l of list.slice(1)) { md += `  - close \`${l.sku}\` (${l.units}u sold, ${l.qty} stock)\n`; closeRows.push([l.sku, chan, String(l.units), String(l.qty), arr[0]!.title, keeper.sku]); toClose++; }
  }
  md += "\n";
}
writeFileSync(join(DL, "amazon-duplicates.md"), md);
writeFileSync(join(DL, "amazon-dup-close.csv"), closeRows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));
console.log(`Active listings grouped: ${groups.size} products.`);
console.log(`Duplicate groups (same product, same channel >1): ${dupGroups}`);
console.log(`Listings proposed to close: ${toClose} -> amazon-dup-close.csv, proposal -> amazon-duplicates.md`);
const withStock = closeRows.slice(1).filter((r) => (parseInt(r[3]!, 10) || 0) > 0).length;
console.log(`  of those, ${withStock} hold stock (FBM close hides it; FBA-with-stock needs UI)`);
