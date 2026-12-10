/**
 * Price-alignment worklist: raise Amazon listings UP to their waylandfarms.com price
 * where Amazon is underpriced by >= $1, from amazon-site-reconcile.csv. Excludes the
 * listings we closed. DRY-RUN by default (VALIDATION_PREVIEW); --commit to write.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-price-align.ts [--commit] [--min=1]
 * Writes amazon-price-align.csv (review the title matches before committing).
 */
import { config } from "dotenv";
import { execSync } from "child_process";
import { readFileSync, writeFileSync, readdirSync, statSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const HOME = process.env.HOME!, DL = join(HOME, "Downloads"), ROOT = join(HOME, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env"), join(ROOT, "packages/db/.env")]) config({ path: p, override: false });
const COMMIT = process.argv.includes("--commit");
const MIN = Number((process.argv.find((a) => a.startsWith("--min=")) ?? "--min=1").split("=")[1]) || 1;
// Per-SKU target overrides (e.g. keep an item under the $10 Low-Price FBA threshold).
const OVERRIDES: Record<string, number> = { "HM.2432-A": 9.99 };
const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const MKT = (process.env.AMAZON_MARKETPLACE_IDS || "ATVPDKIKX0DER").split(",")[0]!;

function parseCsv(t: string): string[][] { const R: string[][] = []; let r: string[] = [], c = "", q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ",") { r.push(c); c = ""; } else if (ch === "\n" || ch === "\r") { if (c !== "" || r.length) { r.push(c); R.push(r); r = []; c = ""; } if (ch === "\r" && t[i + 1] === "\n") i++; } else c += ch; } if (c !== "" || r.length) { r.push(c); R.push(r); } return R; }
function productTypeMap(): Map<string, string> {
  const files = readdirSync(DL).filter((f) => /^Category\+Listings\+Report_\d.*\.xlsm$/.test(f));
  const newest = files.map((f) => ({ f, m: statSync(join(DL, f)).mtimeMs })).sort((a, b) => b.m - a.m)[0]!.f;
  const dir = mkdtempSync(join(tmpdir(), "cat-")); execSync(`unzip -o -q "${join(DL, newest)}" -d "${dir}"`);
  const ss = readFileSync(join(dir, "xl/sharedStrings.xml"), "utf8"); const strings: string[] = [];
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) strings.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""));
  const s = readFileSync(join(dir, "xl/worksheets/sheet5.xml"), "utf8");
  const colOf = (r: string) => { const m = r.match(/^([A-Z]+)/)![1]; let n = 0; for (const ch of m) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const map = new Map<string, string>();
  for (const rm of s.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) { const cells: string[] = []; for (const cm of rm[1].matchAll(/<c[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) { const col = colOf(cm[1]); const isStr = /t="s"/.test(cm[2]); const v = (cm[3].match(/<v>([\s\S]*?)<\/v>/) || [])[1]; cells[col] = v == null ? "" : (isStr ? strings[Number(v)]! : v); } const sku = (cells[2] ?? "").trim(); const pt = (cells[3] ?? "").trim(); if (sku && pt) map.set(sku, pt); }
  return map;
}
let tok: any = null;
async function token() { if (tok && tok.exp > Date.now() + 60000) return tok.t; const r = await fetch("https://api.amazon.com/auth/o2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!, client_id: process.env.AMAZON_LWA_CLIENT_ID!, client_secret: process.env.AMAZON_LWA_CLIENT_SECRET! }) }); const j = await r.json() as any; tok = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return j.access_token; }
async function patch(sku: string, productType: string, price: number) {
  const t = await token();
  const qs = new URLSearchParams({ marketplaceIds: MKT, ...(COMMIT ? {} : { mode: "VALIDATION_PREVIEW" }) });
  const body = { productType, patches: [{ op: "replace", path: "/attributes/purchasable_offer", value: [{ marketplace_id: MKT, currency: "USD", our_price: [{ schedule: [{ value_with_tax: price }] }] }] }] };
  const r = await fetch(`${ENDPOINT}/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}?${qs}`, { method: "PATCH", headers: { "x-amz-access-token": t, "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, body: j };
}

async function main() {
  console.log(`=== price-align === ${COMMIT ? "COMMIT (live)" : "DRY-RUN"} | min gap $${MIN}\n`);
  const rows = parseCsv(readFileSync(join(DL, "amazon-site-reconcile.csv"), "utf8")).slice(1);
  const closed = new Set(parseCsv(readFileSync(join(DL, "amazon-close-now-skus.csv"), "utf8")).slice(1).map((r) => r[0]).filter(Boolean));
  const pt = productTypeMap();

  type W = { sku: string; title: string; amz: number; site: number; type: string | undefined };
  const work: W[] = [];
  for (const r of rows) {
    if (r[0] !== "BOTH") continue; const sku = (r[1] ?? "").trim(); if (!sku || closed.has(sku)) continue;
    if ((r[6] ?? "") !== "yes") continue; // site-enabled only
    const amz = parseFloat(r[3] || "0"), site = parseFloat(r[7] || "0"); const delta = parseFloat(r[8] || "0");
    if (!(site > 0) || !(delta <= -MIN)) continue; // Amazon below site by >= MIN
    work.push({ sku, title: r[2] ?? "", amz, site: OVERRIDES[sku] ?? site, type: pt.get(sku) });
  }
  work.sort((a, b) => (b.site - b.amz) - (a.site - a.amz));

  const outCsv: string[][] = [["SKU", "Title", "AmazonPrice", "NewPrice(site)", "Raise", "ProductType"]];
  for (const w of work) outCsv.push([w.sku, w.title, w.amz.toFixed(2), w.site.toFixed(2), (w.site - w.amz).toFixed(2), w.type ?? "?"]);
  writeFileSync(join(DL, "amazon-price-align.csv"), outCsv.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));

  const over10 = work.filter((w) => w.site > 10).length;
  const noType = work.filter((w) => !w.type).length;
  console.log(`Candidates: ${work.length} listings to raise. ${noType} lack a product type (skipped). ${over10} new prices > $10 (cross the Low-Price FBA threshold).`);
  console.log(`Worklist -> amazon-price-align.csv (REVIEW the title matches before --commit)\n`);
  console.log(`Top 15 raises:`);
  for (const w of work.slice(0, 15)) console.log(`  ${w.sku.padEnd(18)} $${w.amz.toFixed(2)} -> $${w.site.toFixed(2)}  ${w.title.slice(0, 46)}`);

  const missing = ["AMAZON_LWA_CLIENT_ID", "AMAZON_LWA_CLIENT_SECRET", "AMAZON_SP_REFRESH_TOKEN", "AMAZON_SELLER_ID"].filter((k) => !process.env[k]);
  if (missing.length) { console.log(`\nMissing env (${missing.join(", ")}); worklist written, no API calls.`); return; }

  let ok = 0, issues = 0, skipped = 0;
  for (const w of work) {
    if (!w.type) { skipped++; continue; }
    const res = await patch(w.sku, w.type, w.site);
    const errs = (res.body?.issues ?? []).filter((i: any) => i.severity === "ERROR");
    if (res.ok && errs.length === 0 && !res.body?.errors) ok++;
    else { issues++; console.log(`  ${w.sku}: ${res.status} ${JSON.stringify(errs.length ? errs : res.body?.errors ?? res.body).slice(0, 180)}`); }
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(`\n${COMMIT ? "Committed" : "Dry-run"}: ${ok} ok, ${issues} issues, ${skipped} skipped. ${COMMIT ? "" : "Review amazon-price-align.csv, then re-run with --commit."}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
