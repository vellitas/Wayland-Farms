/**
 * Amazon listings runner: applies the reprice + close worklists via SP-API Listings
 * Items (2021-08-01). DRY-RUN by default (Amazon mode=VALIDATION_PREVIEW, no changes);
 * pass --commit to write for real. Self-contained (does not import the server-only
 * lib/amazon.ts) so it runs under tsx on the owner's machine.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-listings-run.ts            # dry-run safe set
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-listings-run.ts --commit   # live writes
 *   ... --include-held    also close the 179 dead-stock FBM listings (default: skip)
 *
 * Reads worklists from ~/Downloads: fbm-reprice.csv, amazon-close-now-skus.csv,
 * amazon-dead-inventory.csv; product types from the newest Category Listings Report.
 * Env (apps/storefront/.env or packages/db/.env): AMAZON_LWA_CLIENT_ID,
 * AMAZON_LWA_CLIENT_SECRET, AMAZON_SP_REFRESH_TOKEN, AMAZON_SELLER_ID, AMAZON_MARKETPLACE_IDS.
 */
import { config } from "dotenv";
import { execSync } from "child_process";
import { readFileSync, readdirSync, statSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const HOME = process.env.HOME!;
const DL = join(HOME, "Downloads");
const ROOT = join(HOME, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env"), join(ROOT, "packages/db/.env")]) config({ path: p, override: false });

const COMMIT = process.argv.includes("--commit");
const INCLUDE_HELD = process.argv.includes("--include-held");
const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const MKT = (process.env.AMAZON_MARKETPLACE_IDS || "ATVPDKIKX0DER").split(",")[0]!;
const REQUIRED = ["AMAZON_LWA_CLIENT_ID", "AMAZON_LWA_CLIENT_SECRET", "AMAZON_SP_REFRESH_TOKEN", "AMAZON_SELLER_ID"];

function parseCsv(t: string): string[][] { const R: string[][] = []; let r: string[] = [], c = "", q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ",") { r.push(c); c = ""; } else if (ch === "\n" || ch === "\r") { if (c !== "" || r.length) { r.push(c); R.push(r); r = []; c = ""; } if (ch === "\r" && t[i + 1] === "\n") i++; } else c += ch; } if (c !== "" || r.length) { r.push(c); R.push(r); } return R; }

function productTypeMap(): Map<string, string> {
  const files = readdirSync(DL).filter((f) => /^Category\+Listings\+Report_\d.*\.xlsm$/.test(f));
  if (!files.length) throw new Error("No Category+Listings+Report_*.xlsm in ~/Downloads");
  const newest = files.map((f) => ({ f, m: statSync(join(DL, f)).mtimeMs })).sort((a, b) => b.m - a.m)[0]!.f;
  const dir = mkdtempSync(join(tmpdir(), "cat-")); execSync(`unzip -o -q "${join(DL, newest)}" -d "${dir}"`);
  const ss = readFileSync(join(dir, "xl/sharedStrings.xml"), "utf8"); const strings: string[] = [];
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) strings.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""));
  const s = readFileSync(join(dir, "xl/worksheets/sheet5.xml"), "utf8");
  const colOf = (r: string) => { const m = r.match(/^([A-Z]+)/)![1]; let n = 0; for (const ch of m) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const map = new Map<string, string>();
  for (const rm of s.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) { const cells: string[] = []; for (const cm of rm[1].matchAll(/<c[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) { const col = colOf(cm[1]); const isStr = /t="s"/.test(cm[2]); const v = (cm[3].match(/<v>([\s\S]*?)<\/v>/) || [])[1]; cells[col] = v == null ? "" : (isStr ? strings[Number(v)]! : v); } const sku = (cells[2] ?? "").trim(); const pt = (cells[3] ?? "").trim(); if (sku && pt) map.set(sku, pt); }
  console.log(`Product types from ${newest}: ${map.size} SKUs`);
  return map;
}

let tok: { t: string; exp: number } | null = null;
async function token(): Promise<string> {
  if (tok && tok.exp > Date.now() + 60_000) return tok.t;
  const r = await fetch("https://api.amazon.com/auth/o2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!, client_id: process.env.AMAZON_LWA_CLIENT_ID!, client_secret: process.env.AMAZON_LWA_CLIENT_SECRET! }) });
  if (!r.ok) throw new Error(`LWA token exchange failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as any; tok = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return j.access_token;
}
async function sp(path: string, opts: { method?: string; query?: Record<string, string | undefined>; body?: unknown } = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const t = await token();
  const qs = opts.query ? "?" + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v != null) as [string, string][]).toString() : "";
  const r = await fetch(`${ENDPOINT}${path}${qs}`, { method: opts.method ?? "GET", headers: { "x-amz-access-token": t, "content-type": "application/json" }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const text = await r.text(); let body: any; try { body = JSON.parse(text); } catch { body = text; }
  return { ok: r.ok, status: r.status, body };
}
const sku2path = (sku: string) => `/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}`;
const getItem = (sku: string) => sp(sku2path(sku), { query: { marketplaceIds: MKT, includedData: "summaries,attributes,offers,fulfillmentAvailability,issues" } });
const patch = (sku: string, productType: string, patches: unknown[]) => sp(sku2path(sku), { method: "PATCH", query: { marketplaceIds: MKT, mode: COMMIT ? undefined : "VALIDATION_PREVIEW" }, body: { productType, patches } });
const repricePatches = (price: number) => [{ op: "replace", path: "/attributes/purchasable_offer", value: [{ marketplace_id: MKT, currency: "USD", our_price: [{ schedule: [{ value_with_tax: price }] }] }] }];
// Close = skip_offer true (Amazon's "do not offer this SKU"): inactivates the listing
// while keeping it, reversible by setting skip_offer false. Validated VALID on FBM + FBA.
const closePatches = [{ op: "replace", path: "/attributes/skip_offer", value: [{ marketplace_id: MKT, value: true }] }];

type Action = { sku: string; kind: "reprice" | "close"; price?: number };

async function main() {
  console.log(`\n=== Amazon listings runner === ${COMMIT ? "COMMIT (LIVE WRITES)" : "DRY-RUN (validation only, no changes)"}${INCLUDE_HELD ? " +held" : ""}\n`);
  const pt = productTypeMap();

  const plan: Action[] = [];
  for (const r of parseCsv(readFileSync(join(DL, "fbm-reprice.csv"), "utf8")).slice(1)) if (r[0]) plan.push({ sku: r[0], kind: "reprice", price: parseFloat(r[4] || "0") });
  for (const r of parseCsv(readFileSync(join(DL, "amazon-close-now-skus.csv"), "utf8")).slice(1)) if (r[0]) plan.push({ sku: r[0], kind: "close" });
  if (INCLUDE_HELD) for (const r of parseCsv(readFileSync(join(DL, "amazon-dead-inventory.csv"), "utf8")).slice(1)) if (r[0]) plan.push({ sku: r[0], kind: "close" });

  const reprices = plan.filter((a) => a.kind === "reprice").length;
  const noType = plan.filter((a) => !pt.get(a.sku));
  console.log(`Plan: ${reprices} reprices + ${plan.length - reprices} closes = ${plan.length} actions`);
  if (noType.length) console.log(`  ${noType.length} will be SKIPPED (no product type in listings report): ${noType.slice(0, 6).map((a) => a.sku).join(", ")}${noType.length > 6 ? " ..." : ""}`);

  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) {
    console.log(`\nNot yet runnable against Amazon. Set these env vars then re-run:\n  ${missing.join("\n  ")}`);
    console.log(`\nPlan preview (first 10):`);
    for (const a of plan.slice(0, 10)) console.log(`  ${a.kind.padEnd(7)} ${a.sku.padEnd(18)} ${a.kind === "reprice" ? "-> $" + a.price : ""}  [productType ${pt.get(a.sku) || "?"}]`);
    console.log(`\nReady. Add --commit to write for real (default is dry-run).`);
    return;
  }

  // Step 1: schema check on the first typed SKU.
  const first = plan.find((a) => pt.get(a.sku));
  if (first) {
    console.log(`\nSchema check on ${first.sku}...`);
    const g = await getItem(first.sku);
    if (!g.ok) { console.log(`  FAILED ${g.status}: ${JSON.stringify(g.body).slice(0, 300)}`); console.log(`  (fix credentials/roles before proceeding)`); return; }
    console.log(`  ok: productType=${g.body?.summaries?.[0]?.productType ?? "?"}, status=${g.body?.summaries?.[0]?.status ?? "?"}`);
  }

  // Step 2: run each (dry-run unless --commit).
  let ok = 0, issues = 0, skipped = 0;
  for (const a of plan) {
    const type = pt.get(a.sku); if (!type) { skipped++; continue; }
    const res = await patch(a.sku, type, a.kind === "reprice" ? repricePatches(a.price!) : closePatches);
    const errs = (res.body?.issues ?? []).filter((i: any) => i.severity === "ERROR");
    if (res.ok && errs.length === 0) ok++;
    else { issues++; console.log(`  ${a.kind} ${a.sku}: ${res.status} ${JSON.stringify(errs.length ? errs : res.body).slice(0, 220)}`); }
    await new Promise((r) => setTimeout(r, 300)); // gentle on rate limits
  }
  console.log(`\n${COMMIT ? "COMMITTED" : "Dry-run"}: ${ok} ok, ${issues} with issues, ${skipped} skipped (no product type).`);
  if (!COMMIT && issues === 0) console.log(`All validated. Re-run with --commit to apply for real.`);
}
main().catch((e) => { console.error(e); process.exit(1); });
