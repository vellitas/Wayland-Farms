/**
 * Publish Standard A+ content via SP-API (aplus 2020-11-01 + uploads 2020-11-01).
 * Uploads the 8 shared images once, then builds one content document per variety
 * (shared hero + why + grow modules, per-variety About text) and submits for approval.
 * PILOT by default: runs only the first variety; add --all once it validates.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-aplus-publish.ts [--all]
 */
import { config } from "dotenv";
import { readFileSync } from "fs";
import { execSync } from "child_process";
import { tmpdir } from "os";
import { createHash } from "crypto";
import { join } from "path";
const ROOT = join(process.env.HOME!, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env")]) config({ path: p, override: false });
const ALL = process.argv.includes("--all");
const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const MKT = (process.env.AMAZON_MARKETPLACE_IDS || "ATVPDKIKX0DER").split(",")[0]!;
const IMGDIR = "/Users/svshearer/iCloud Drive (Archive)/Wayland Chiles/Amazon A+ Content Images";
const IMG = {
  hero: "Module A, hero banner - 970 x 300 - Wayland Chiles.png",
  why1: "Why #1, Grown in the USA (hand with packet) - Wayland Chiles.png",
  why2: "Why #2, Untreated & non-GMO (seedlings) - Wayland Chiles.png",
  why3: "Why #3, Packed fresh - Wayland Chiles.png",
  grow1: "Grow step 1, Sow - Wayland Chiles.png",
  grow2: "Grow step 2, Transplant - Wayland Chiles.png",
  grow3: "Grow step 3, Grow - Wayland Chiles.png",
  grow4: "Grow step 4, Harvest - Wayland Chiles.png",
};

let tok: any = null;
async function token() { if (tok && tok.exp > Date.now() + 60000) return tok.t; const r = await fetch("https://api.amazon.com/auth/o2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!, client_id: process.env.AMAZON_LWA_CLIENT_ID!, client_secret: process.env.AMAZON_LWA_CLIENT_SECRET! }) }); const j = await r.json() as any; tok = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return j.access_token; }
async function sp(method: string, path: string, opts: { query?: Record<string, string>; body?: unknown } = {}) {
  const t = await token(); const qs = opts.query ? "?" + new URLSearchParams(opts.query) : "";
  const r = await fetch(`${ENDPOINT}${path}${qs}`, { method, headers: { "x-amz-access-token": t, "content-type": "application/json" }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const text = await r.text(); let b: any; try { b = JSON.parse(text); } catch { b = text; } return { ok: r.ok, status: r.status, body: b };
}

async function uploadImage(file: string): Promise<string> {
  // Normalize every image to max 1000px (downscale-only) so it stays under the 3 MiB
  // A+ upload cap AND its dimensions match the crop spec. Originals untouched.
  const out = join(tmpdir(), "aplus_" + file.replace(/[^a-zA-Z0-9.]/g, "_"));
  execSync(`sips -Z 1000 ${JSON.stringify(join(IMGDIR, file))} --out ${JSON.stringify(out)}`, { stdio: "ignore" });
  const bytes = readFileSync(out);
  const md5 = createHash("md5").update(bytes).digest("base64");
  const dest = await sp("POST", "/uploads/2020-11-01/uploadDestinations/aplus/2020-11-01/contentDocuments", { query: { marketplaceIds: MKT, contentMD5: md5, contentType: "image/png" } });
  if (!dest.ok) throw new Error(`upload-dest ${dest.status}: ${JSON.stringify(dest.body).slice(0, 300)}`);
  // Amazon returns an S3 POST-policy form: post the signed query params as form fields, file last.
  const d = dest.body.payload; const u = new URL(d.url); const form = new FormData();
  for (const [k, v] of u.searchParams) form.append(k, v);
  form.append("file", new Blob([bytes], { type: "image/png" }), "image.png");
  const up = await fetch(`${u.origin}${u.pathname}`, { method: "POST", body: form });
  if (!up.ok) throw new Error(`S3 upload ${up.status}: ${(await up.text()).slice(0, 200)}`);
  return d.uploadDestinationId as string;
}

const txt = (value: string) => ({ value, decoratorSet: [] });
const bodyT = (value: string) => ({ textList: [{ value, decoratorSet: [] }] });
const imgC = (id: string, w: number, h: number, alt: string) => ({ uploadDestinationId: id, imageCropSpecification: { size: { width: { value: w, units: "pixels" }, height: { value: h, units: "pixels" } }, offset: { x: { value: 0, units: "pixels" }, y: { value: 0, units: "pixels" } } }, altText: alt });
const SQ = 1000;

function buildModules(ids: Record<string, string>, about: { h: string; b: string }) {
  return [
    { contentModuleType: "STANDARD_IMAGE_TEXT_OVERLAY", standardImageTextOverlay: { overlayColorType: "DARK", block: { image: imgC(ids.hero!, 970, 300, "Wayland Chiles family seed farm"), headline: txt("Seed from a small family farm in Florida"), body: bodyT("Wayland Chiles grows and ships every variety in the USA. Untreated, non-GMO, open-pollinated seed, packed fresh and germination tested.") } } },
    { contentModuleType: "STANDARD_TEXT", standardText: { headline: txt(about.h), body: bodyT(about.b) } },
    { contentModuleType: "STANDARD_FOUR_IMAGE_TEXT_QUADRANT", standardFourImageTextQuadrant: {
      block1: { image: imgC(ids.grow1!, SQ, SQ, "Sowing seeds"), headline: txt("Start"), body: bodyT("Sow indoors 8 to 10 weeks before last frost; keep the soil warm for germination.") },
      block2: { image: imgC(ids.grow2!, SQ, SQ, "Transplanting a seedling"), headline: txt("Transplant"), body: bodyT("Move seedlings out after frost into full sun.") },
      block3: { image: imgC(ids.grow3!, SQ, SQ, "Mature plant with pods"), headline: txt("Grow"), body: bodyT("Steady water and feeding on compact, productive plants.") },
      block4: { image: imgC(ids.grow4!, SQ, SQ, "Harvesting ripe pods"), headline: txt("Harvest"), body: bodyT("Pick at ripe color; use fresh, dried, or in sauce.") } } },
    { contentModuleType: "STANDARD_THREE_IMAGE_TEXT", standardThreeImageText: { headline: txt("Why Wayland Chiles"),
      block1: { image: imgC(ids.why1!, SQ, SQ, "Hand holding a seed packet"), headline: txt("Grown in the USA"), body: bodyT("Produced and shipped from our Florida family farm.") },
      block2: { image: imgC(ids.why2!, SQ, SQ, "Healthy seedlings"), headline: txt("Untreated and non-GMO"), body: bodyT("Open-pollinated seed you can save and regrow.") },
      block3: { image: imgC(ids.why3!, SQ, SQ, "Resealable seed packet"), headline: txt("Packed fresh"), body: bodyT("Resealable packets with planting guidance in every order.") } } },
  ];
}

const VARIETIES = [
  { sku: "FBA.US.WC-CCS.CR", name: "Carolina Reaper", about: { h: "One of the world's hottest chiles", b: "The Carolina Reaper averages over 1.5 million Scoville, with wrinkled red pods and a signature stinger tail. Behind the heat is real flavor, sweet and fruity with notes of cinnamon and chocolate, which is why it anchors so many hot sauces and salsas." } },
  { sku: "FBA.CAS.PPR", name: "Peter Pepper", about: { h: "The famously shaped novelty heirloom", b: "A conversation-starting heirloom known for its unusual pod shape and a crisp, bright pepper flavor at a mild to medium heat. As fun to gift as it is to grow, and genuinely good in the kitchen." } },
  { sku: "FBA.US.CAS.ANAG.1", name: "Guajillo", about: { h: "The workhorse of Mexican cooking", b: "The guajillo is a mild, rich, fruity dried chile and the backbone of authentic moles, red sauces, adobos, and birria. Long slender pods ripen deep red and dry beautifully for year-round use." } },
  { sku: "FBA.US.CAS.JIM.1", name: "Jimmy Nardello", about: { h: "A legendary sweet Italian frying pepper", b: "An Italian heirloom carried to America and kept in one family for generations. Long, thin pods ripen deep red with no heat at all, turning silky and intensely sweet when fried in olive oil." } },
  { sku: "FBA.CAS.CHIB", name: "Chiltepin", about: { h: "The heirloom wild chile", b: "The chiltepin, or bird pepper, is the heirloom wild ancestor of many domesticated chiles. Pea-sized round pods carry a fierce, bright heat that flashes and fades fast, treasured for salsas, stews, and pepper vinegar." } },
];

async function asinFor(sku: string): Promise<string | null> {
  const r = await sp("GET", `/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}`, { query: { marketplaceIds: MKT, includedData: "summaries" } });
  return r.ok ? (r.body?.summaries?.[0]?.asin ?? null) : null;
}

async function main() {
  console.log(`=== A+ publish === ${ALL ? "ALL 5" : "PILOT (Carolina Reaper only)"}\n`);
  // 1) Probe A+ access
  const probe = await sp("GET", "/aplus/2020-11-01/contentDocuments", { query: { marketplaceId: MKT } });
  if (probe.status === 403) { console.log(`A+ Content role NOT authorized (403). Add the "A+ Content Manager" role to the app and re-authorize, then re-run.`); return; }
  console.log(`A+ access probe: ${probe.status} (ok)`);

  // 2) Upload the 8 shared images once
  console.log(`Uploading 8 shared images...`);
  const ids: Record<string, string> = {};
  for (const [slot, file] of Object.entries(IMG)) { ids[slot] = await uploadImage(file); console.log(`  ${slot}: ${ids[slot]}`); await new Promise((r) => setTimeout(r, 300)); }

  const list = ALL ? VARIETIES.slice(1) : VARIETIES.slice(0, 1); // --all = the 4 after the piloted Carolina Reaper
  for (const v of list) {
    const asin = await asinFor(v.sku);
    if (!asin) { console.log(`\n${v.name}: no ASIN for ${v.sku}, skipping`); continue; }
    console.log(`\n${v.name} (${asin})`);
    const doc = { contentDocument: { name: `WC ${v.name} A+`, contentType: "EBC", locale: "en-US", contentModuleList: buildModules(ids, v.about) } };
    const created = await sp("POST", "/aplus/2020-11-01/contentDocuments", { query: { marketplaceId: MKT }, body: doc });
    if (!created.ok) { console.log(`  create FAILED ${created.status}: ${JSON.stringify(created.body).slice(0, 500)}`); continue; }
    const key = created.body?.contentReferenceKey; console.log(`  created ${key}`);
    const rel = await sp("POST", `/aplus/2020-11-01/contentDocuments/${key}/asins`, { query: { marketplaceId: MKT }, body: { asinSet: [asin] } });
    console.log(`  asin relate: ${rel.status}${rel.ok ? "" : " " + JSON.stringify(rel.body).slice(0, 300)}`);
    const sub = await sp("POST", `/aplus/2020-11-01/contentDocuments/${key}/approvalSubmissions`, { query: { marketplaceId: MKT } });
    console.log(`  submit for approval: ${sub.status}${sub.ok ? " (submitted to Amazon moderation)" : " " + JSON.stringify(sub.body).slice(0, 300)}`);
  }
  console.log(`\nDone. ${ALL ? "" : "If the pilot looks right in A+ Content Manager, re-run with --all for the other 4."}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
