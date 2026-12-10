/**
 * Apply standardized listing content (item_name, Item Highlights, 5 bullets,
 * description, backend keywords, plant attributes) from ~/Downloads/listing-content.json
 * via SP-API. DRY-RUN by default (VALIDATION_PREVIEW); --commit to write.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-listing-content.ts [--commit]
 */
import { config } from "dotenv";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
const DL = join(process.env.HOME!, "Downloads"), ROOT = join(process.env.HOME!, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env"), join(ROOT, "packages/db/.env")]) config({ path: p, override: false });
const COMMIT = process.argv.includes("--commit");
const ONLY = (process.argv.find((a) => a.startsWith("--only="))?.split("=")[1] ?? "").split(",").filter(Boolean);
const FILE = process.argv.find((a) => a.startsWith("--file="))?.split("=")[1] ?? "listing-content.json";
const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const MKT = (process.env.AMAZON_MARKETPLACE_IDS || "ATVPDKIKX0DER").split(",")[0]!;
const TAG = "en_US";
const loc = (value: string) => [{ value, marketplace_id: MKT, language_tag: TAG }];
const locNoLang = (value: string) => [{ value, marketplace_id: MKT }];

let tok: any = null;
async function token() { if (tok && tok.exp > Date.now() + 60000) return tok.t; const r = await fetch("https://api.amazon.com/auth/o2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!, client_id: process.env.AMAZON_LWA_CLIENT_ID!, client_secret: process.env.AMAZON_LWA_CLIENT_SECRET! }) }); const j = await r.json() as any; tok = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return j.access_token; }
async function patch(sku: string, productType: string, patches: unknown[]) {
  const t = await token();
  const qs = new URLSearchParams({ marketplaceIds: MKT, ...(COMMIT ? {} : { mode: "VALIDATION_PREVIEW" }) });
  const r = await fetch(`${ENDPOINT}/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}?${qs}`, { method: "PATCH", headers: { "x-amz-access-token": t, "content-type": "application/json" }, body: JSON.stringify({ productType, patches }) });
  return { ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) };
}

type Item = { sku: string; productType: string; item_name: string; highlights: string; bullets: string[]; description: string; keywords: string; sun?: string; zone?: string };

async function main() {
  console.log(`=== listing-content === ${COMMIT ? "COMMIT (live)" : "DRY-RUN (validation only)"}\n`);
  const all: Item[] = JSON.parse(readFileSync(join(DL, FILE), "utf8"));
  const items = ONLY.length ? all.filter((i) => ONLY.includes(i.sku)) : all;
  const review: string[][] = [["SKU", "Result", "NameLen", "HighlightsLen", "Bullets", "KwLen", "Detail"]];
  let ok = 0, bad = 0;
  for (const it of items) {
    if (it.item_name.length > 75 || it.highlights.length > 125 || it.bullets.length !== 5) {
      bad++; review.push([it.sku, "ISSUE limits", String(it.item_name.length), String(it.highlights.length), String(it.bullets.length), "", "name>75 / hi>125 / bullets!=5"]);
      console.log(`  ${it.sku.padEnd(18)} ISSUE limits name=${it.item_name.length} hi=${it.highlights.length} bullets=${it.bullets.length}`); continue;
    }
    const patches: unknown[] = [
      { op: "replace", path: "/attributes/item_name", value: loc(it.item_name) },
      { op: "replace", path: "/attributes/title_differentiation", value: loc(it.highlights) },
      { op: "replace", path: "/attributes/bullet_point", value: it.bullets.map((b) => ({ value: b, marketplace_id: MKT, language_tag: TAG })) },
      { op: "replace", path: "/attributes/product_description", value: loc(it.description) },
      { op: "replace", path: "/attributes/generic_keyword", value: loc(it.keywords) },
    ];
    if (it.sun) patches.push({ op: "replace", path: "/attributes/sunlight_exposure", value: locNoLang(it.sun) });
    if (it.zone) patches.push({ op: "replace", path: "/attributes/usda_hardiness_zone", value: locNoLang(it.zone) });

    const res = await patch(it.sku, it.productType, patches);
    const errs = (res.body?.issues ?? []).filter((i: any) => i.severity === "ERROR");
    const good = res.ok && errs.length === 0 && !res.body?.errors;
    good ? ok++ : bad++;
    const detail = good ? "" : JSON.stringify(errs.length ? errs : res.body?.errors ?? res.body).slice(0, 300);
    review.push([it.sku, good ? "OK" : `ISSUE ${res.status}`, String(it.item_name.length), String(it.highlights.length), String(it.bullets.length), String(it.keywords.length), detail]);
    console.log(`  ${it.sku.padEnd(18)} ${good ? "OK" : "ISSUE"} name=${it.item_name.length} hi=${it.highlights.length} ${good ? "" : detail}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  writeFileSync(join(DL, "amazon-listing-content-review.csv"), review.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));
  console.log(`\n${COMMIT ? "Committed" : "Dry-run"}: ${ok} ok, ${bad} issues. Review: amazon-listing-content-review.csv`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
