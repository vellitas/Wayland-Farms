/**
 * Close a list of SKUs via skip_offer=true (reversible, keeps stock). Reads a CSV
 * whose first column is the SKU (default amazon-dup-close.csv). DRY-RUN unless --commit.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-close-skus.ts [--file=amazon-dup-close.csv] [--commit]
 */
import { config } from "dotenv";
import { execSync } from "child_process";
import { readFileSync, readdirSync, statSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
const DL = join(process.env.HOME!, "Downloads"), ROOT = join(process.env.HOME!, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env")]) config({ path: p, override: false });
const COMMIT = process.argv.includes("--commit");
const FILE = process.argv.find((a) => a.startsWith("--file="))?.split("=")[1] ?? "amazon-dup-close.csv";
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
async function close(sku: string, pt: string) {
  const t = await token(); const qs = new URLSearchParams({ marketplaceIds: MKT, ...(COMMIT ? {} : { mode: "VALIDATION_PREVIEW" }) });
  const body = { productType: pt, patches: [{ op: "replace", path: "/attributes/skip_offer", value: [{ marketplace_id: MKT, value: true }] }] };
  const r = await fetch(`${ENDPOINT}/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}?${qs}`, { method: "PATCH", headers: { "x-amz-access-token": t, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) };
}
async function main() {
  console.log(`=== close SKUs === ${COMMIT ? "COMMIT (live)" : "DRY-RUN"} | ${FILE}\n`);
  const pt = productTypeMap();
  const skus = [...new Set(parseCsv(readFileSync(join(DL, FILE), "utf8")).slice(1).map((r) => r[0]).filter(Boolean))] as string[];
  let ok = 0, issues = 0, skip = 0;
  for (const sku of skus) {
    const type = pt.get(sku); if (!type) { skip++; console.log(`  ${sku}: no product type, skip`); continue; }
    const res = await close(sku, type);
    const errs = (res.body?.issues ?? []).filter((i: any) => i.severity === "ERROR");
    if (res.ok && errs.length === 0 && !res.body?.errors) ok++; else { issues++; console.log(`  ${sku}: ${res.status} ${JSON.stringify(errs.length ? errs : res.body?.errors ?? res.body).slice(0, 160)}`); }
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(`\n${COMMIT ? "Committed" : "Dry-run"}: ${ok} ok, ${issues} issues, ${skip} skipped (${skus.length} SKUs).`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
