/**
 * Fix Amazon titles that exceed the 75-char Item Name limit: move the overflow into
 * Item Highlights (title_differentiation). Dry-run by default; --commit to write.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-fix-titles.ts [--commit]
 */
import { config } from "dotenv";
import { join } from "path";
const ROOT = join(process.env.HOME!, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env"), join(ROOT, "packages/db/.env")]) config({ path: p, override: false });
const COMMIT = process.argv.includes("--commit");
const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const MKT = (process.env.AMAZON_MARKETPLACE_IDS || "ATVPDKIKX0DER").split(",")[0]!;

const EDITS = [
  { sku: "CAS.ANAG.1", name: "Wayland Chiles Guajillo Chile Pepper Seeds, Heirloom, 20 Seeds", hi: "Non-GMO, untreated, open-pollinated" },
  { sku: "FBA.US.CAS.ANAG.1", name: "Wayland Chiles Guajillo Chile Pepper Seeds, Heirloom, 20 Seeds", hi: "Non-GMO, untreated, open-pollinated" },
  { sku: "COL.SLS.EXT.1", name: "Wayland Chiles Extraordinary Cherry Tomato Collection, 80 Seeds", hi: "4 varieties" },
];

let tok: any = null;
async function token() { if (tok && tok.exp > Date.now() + 60000) return tok.t; const r = await fetch("https://api.amazon.com/auth/o2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!, client_id: process.env.AMAZON_LWA_CLIENT_ID!, client_secret: process.env.AMAZON_LWA_CLIENT_SECRET! }) }); const j = await r.json() as any; tok = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return j.access_token; }
async function sp(path: string, opts: { method?: string; query?: Record<string, string | undefined>; body?: unknown } = {}) { const t = await token(); const qs = opts.query ? "?" + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v != null) as [string, string][]).toString() : ""; const r = await fetch(`${ENDPOINT}${path}${qs}`, { method: opts.method ?? "GET", headers: { "x-amz-access-token": t, "content-type": "application/json" }, body: opts.body ? JSON.stringify(opts.body) : undefined }); const text = await r.text(); let body: any; try { body = JSON.parse(text); } catch { body = text; } return { ok: r.ok, status: r.status, body }; }
const itemPath = (sku: string) => `/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}`;

async function main() {
  console.log(`=== fix-titles === ${COMMIT ? "COMMIT (live)" : "DRY-RUN (validation only)"}\n`);
  if (["AMAZON_LWA_CLIENT_ID", "AMAZON_LWA_CLIENT_SECRET", "AMAZON_SP_REFRESH_TOKEN", "AMAZON_SELLER_ID"].some((k) => !process.env[k])) { console.log("Missing Amazon env vars."); return; }
  let ok = 0, bad = 0;
  for (const e of EDITS) {
    if (e.name.length > 75) { console.log(`  ${e.sku}: proposed name is ${e.name.length} chars (>75), skipping`); bad++; continue; }
    const cur = await sp(itemPath(e.sku), { query: { marketplaceIds: MKT, includedData: "summaries,attributes" } });
    if (!cur.ok) { console.log(`  ${e.sku}: read failed ${cur.status}`); bad++; continue; }
    const productType = cur.body?.summaries?.[0]?.productType ?? "PLANT_SEED";
    const tag = cur.body?.attributes?.item_name?.[0]?.language_tag ?? "en_US";
    const value = (v: string) => [{ value: v, language_tag: tag, marketplace_id: MKT }];
    const patches = [
      { op: "replace", path: "/attributes/item_name", value: value(e.name) },
      { op: "replace", path: "/attributes/title_differentiation", value: value(e.hi) },
    ];
    const res = await sp(itemPath(e.sku), { method: "PATCH", query: { marketplaceIds: MKT, mode: COMMIT ? undefined : "VALIDATION_PREVIEW" }, body: { productType, patches } });
    const errs = (res.body?.issues ?? []).filter((i: any) => i.severity === "ERROR");
    const good = res.ok && errs.length === 0 && !res.body?.errors;
    console.log(`  ${e.sku} (${productType}): ${good ? "OK" : "ISSUE"} [${res.status} ${res.body?.status ?? ""}] name=${e.name.length}c${good ? "" : " " + JSON.stringify(errs.length ? errs : res.body?.errors ?? res.body).slice(0, 220)}`);
    good ? ok++ : bad++;
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(`\n${COMMIT ? "Committed" : "Dry-run"}: ${ok} ok, ${bad} issue(s).`);
  if (!COMMIT && bad === 0) console.log(`All valid. Re-run with --commit to apply.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
