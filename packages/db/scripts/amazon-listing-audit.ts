/**
 * Content/SEO audit of every active Amazon listing via SP-API. Read-only. Flags
 * inconsistencies: title length, missing Item Highlights (title_differentiation),
 * bullet count + boilerplate-in-description + external links (99300 risk), missing
 * description, missing/weak backend keywords (generic_keyword), and missing plant
 * attributes. Writes amazon-listing-audit.csv.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-listing-audit.ts
 */
import { config } from "dotenv";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
const DL = join(process.env.HOME!, "Downloads"), ROOT = join(process.env.HOME!, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env"), join(ROOT, "packages/db/.env")]) config({ path: p, override: false });
const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const MKT = (process.env.AMAZON_MARKETPLACE_IDS || "ATVPDKIKX0DER").split(",")[0]!;
const PLANT_ATTRS = ["sunlight_exposure", "usda_hardiness_zone", "moisture_needs", "expected_plant_height", "expected_planting_period", "soil_type"];

let tok: any = null;
async function token() { if (tok && tok.exp > Date.now() + 60000) return tok.t; const r = await fetch("https://api.amazon.com/auth/o2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!, client_id: process.env.AMAZON_LWA_CLIENT_ID!, client_secret: process.env.AMAZON_LWA_CLIENT_SECRET! }) }); const j = await r.json() as any; tok = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return j.access_token; }
async function get(sku: string) { const t = await token(); const r = await fetch(`${ENDPOINT}/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}?marketplaceIds=${MKT}&includedData=attributes`, { headers: { "x-amz-access-token": t } }); return r.ok ? (await r.json() as any) : null; }
const val = (a: any, k: string) => a?.[k]?.[0]?.value ?? "";
const vals = (a: any, k: string) => (a?.[k] ?? []).map((x: any) => x?.value).filter(Boolean) as string[];

async function main() {
  const skus = readFileSync(join(DL, "Active+Listings+Report_12-09-2026.txt"), "utf8").replace(/^﻿/, "").split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split("\t")[3]!.trim()).filter(Boolean);
  const uniq = [...new Set(skus)];
  const out: string[][] = [["SKU", "NameLen", "Highlights", "Bullets", "HasDesc", "DescBoilerplate", "ExternalLink", "Keywords", "KwLen", "PlantAttrs(/6)", "Flags"]];
  const tally = { over75: 0, noHi: 0, bulletsLt5: 0, noBullets: 0, noDesc: 0, boiler: 0, link: 0, noKw: 0, plantLt4: 0 };
  let n = 0;
  for (const sku of uniq) {
    const b = await get(sku); n++;
    if (!b) { out.push([sku, "", "", "", "", "", "", "", "", "", "READ_FAILED"]); await new Promise((r) => setTimeout(r, 250)); continue; }
    const a = b.attributes ?? {};
    const name = val(a, "item_name"); const hi = val(a, "title_differentiation");
    const bullets = vals(a, "bullet_point"); const desc = val(a, "product_description");
    const kw = vals(a, "generic_keyword"); const kwLen = kw.join(" ").length;
    const blob = (bullets.join(" ") + " " + desc).toLowerCase();
    const boiler = /wayland chiles is a small family/i.test(desc) || /^wayland chiles is a/i.test(desc.trim());
    const link = /https?:\/\/|www\.|\.com|\.net|@/.test(blob);
    const plant = PLANT_ATTRS.filter((k) => a[k]?.length).length;
    const flags: string[] = [];
    if (name.length > 75) { flags.push("title>75"); tally.over75++; }
    if (!hi) { flags.push("no-highlights"); tally.noHi++; }
    if (bullets.length === 0) { flags.push("no-bullets"); tally.noBullets++; } else if (bullets.length < 5) { flags.push("bullets<5"); tally.bulletsLt5++; }
    if (!desc) { flags.push("no-desc"); tally.noDesc++; }
    if (boiler) { flags.push("desc-boilerplate"); tally.boiler++; }
    if (link) { flags.push("external-link"); tally.link++; }
    if (kw.length === 0) { flags.push("no-keywords"); tally.noKw++; }
    if (plant < 4) { flags.push("plant-attrs<4"); tally.plantLt4++; }
    out.push([sku, String(name.length), hi ? "y" : "", String(bullets.length), desc ? "y" : "", boiler ? "y" : "", link ? "y" : "", String(kw.length), String(kwLen), String(plant), flags.join(" ")]);
    if (n % 50 === 0) console.log(`  ...${n}/${uniq.length}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  writeFileSync(join(DL, "amazon-listing-audit.csv"), out.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));
  console.log(`\nAudited ${uniq.length} active listings. Issue counts:`);
  console.log(`  title>75: ${tally.over75} | no Item Highlights: ${tally.noHi} | no bullets: ${tally.noBullets} | <5 bullets: ${tally.bulletsLt5}`);
  console.log(`  no description: ${tally.noDesc} | desc leads with boilerplate: ${tally.boiler} | external link (99300 risk): ${tally.link}`);
  console.log(`  no backend keywords: ${tally.noKw} | plant attrs <4 of 6: ${tally.plantLt4}`);
  console.log(`\nWrote amazon-listing-audit.csv`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
