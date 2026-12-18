/**
 * Full reprice sweep: raise every active Amazon listing that is priced below its
 * current waylandfarms.com price up to the site price. Unlike the earlier align (which
 * only handled reconciler "BOTH" rows), this also recovers AMAZON_ONLY listings via
 * amazon-rematch.json and a conservative title match, and compares against LIVE Amazon
 * prices (SP-API) and CURRENT DB site prices. DRY-RUN by default; --commit to write.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-reprice-sweep.ts [--commit] [--min=0.25]
 * Writes amazon-reprice-sweep.csv for review.
 */
import "../migrate/env";
import { db, sql } from "../src/index";
import { config } from "dotenv";
import { execSync } from "child_process";
import { readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os"; import { join } from "path";
const ROOT = join(process.env.HOME!, "wayland-farms"), DL = join(process.env.HOME!, "Downloads");
for (const p of ["apps/storefront/.env.local", "apps/storefront/.env"]) config({ path: join(ROOT, p), override: false });
const COMMIT = process.argv.includes("--commit");
const MIN = Number((process.argv.find(a => a.startsWith("--min=")) ?? "--min=0.25").split("=")[1]) || 0.25;
const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const MKT = (process.env.AMAZON_MARKETPLACE_IDS || "ATVPDKIKX0DER").split(",")[0]!;

function parseCsv(t: string): string[][] { const R: string[][] = []; let r: string[] = [], c = "", q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ",") { r.push(c); c = ""; } else if (ch === "\n" || ch === "\r") { if (c !== "" || r.length) { r.push(c); R.push(r); r = []; c = ""; } if (ch === "\r" && t[i + 1] === "\n") i++; } else c += ch; } if (c !== "" || r.length) { r.push(c); R.push(r); } return R; }
function ptMap(): Map<string, string> {
  const newest = readdirSync(DL).filter(f => /^Category\+Listings\+Report_\d.*\.xlsm$/.test(f)).map(f => ({ f, m: statSync(join(DL, f)).mtimeMs })).sort((a, b) => b.m - a.m)[0]!.f;
  const dir = mkdtempSync(join(tmpdir(), "c-")); execSync(`unzip -o -q "${join(DL, newest)}" -d "${dir}"`);
  const ss = readFileSync(join(dir, "xl/sharedStrings.xml"), "utf8"); const strings: string[] = [];
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) strings.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(""));
  const s = readFileSync(join(dir, "xl/worksheets/sheet5.xml"), "utf8");
  const colOf = (r: string) => { const m = r.match(/^([A-Z]+)/)![1]; let n = 0; for (const ch of m) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const map = new Map<string, string>();
  for (const rm of s.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) { const cells: string[] = []; for (const cm of rm[1].matchAll(/<c[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) { const col = colOf(cm[1]); const isStr = /t="s"/.test(cm[2]); const v = (cm[3].match(/<v>([\s\S]*?)<\/v>/) || [])[1]; cells[col] = v == null ? "" : (isStr ? strings[Number(v)]! : v); } const sku = (cells[2] ?? "").trim(); const pt = (cells[3] ?? "").trim(); if (sku && pt) map.set(sku, pt); }
  return map;
}
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\b(wayland|chiles|chile|seeds?|organic|heirloom|non|gmo|untreated|grown|ships?|from|the|us|usa|in|and|pepper|hot|sweet)\b/g, " ").split(/\s+/).filter(x => x.length > 2);

let tok: any = null;
async function token() { if (tok && tok.exp > Date.now() + 60000) return tok.t; const r = await fetch("https://api.amazon.com/auth/o2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!, client_id: process.env.AMAZON_LWA_CLIENT_ID!, client_secret: process.env.AMAZON_LWA_CLIENT_SECRET! }) }); const j = await r.json() as any; tok = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return j.access_token; }
async function livePrice(sku: string): Promise<{ price: number | null; type?: string }> {
  const t = await token(); const qs = new URLSearchParams({ marketplaceIds: MKT, includedData: "offers,summaries" });
  const r = await fetch(`${ENDPOINT}/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}?${qs}`, { headers: { "x-amz-access-token": t } });
  if (!r.ok) return { price: null }; const j = await r.json() as any;
  const price = j.offers?.[0]?.price?.amount != null ? Number(j.offers[0].price.amount) : null;
  return { price, type: j.summaries?.[0]?.productType };
}
async function patch(sku: string, pt: string, price: number, commit: boolean) {
  const t = await token(); const qs = new URLSearchParams({ marketplaceIds: MKT, ...(commit ? {} : { mode: "VALIDATION_PREVIEW" }) });
  const body = { productType: pt, patches: [{ op: "replace", path: "/attributes/purchasable_offer", value: [{ marketplace_id: MKT, currency: "USD", our_price: [{ schedule: [{ value_with_tax: price }] }] }] }] };
  const r = await fetch(`${ENDPOINT}/listings/2021-08-01/items/${process.env.AMAZON_SELLER_ID}/${encodeURIComponent(sku)}?${qs}`, { method: "PATCH", headers: { "x-amz-access-token": t, "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json() as any; const errs = (j.issues ?? []).filter((i: any) => i.severity === "ERROR");
  return { ok: r.ok && !errs.length, status: r.status, errs };
}

async function main() {
  console.log(`=== reprice sweep === ${COMMIT ? "COMMIT (live)" : "DRY-RUN"} | min gap $${MIN}\n`);
  // Current DB site prices by normalized name.
  const prods = (await db.execute(sql`select name, coalesce(price_from_cents,(select min(price_cents) from variants v where v.product_id=p.id)) price, enabled from products p where kind='seed' and sku not like 'BUNDLE-%'`)) as unknown as { name: string; price: number; enabled: boolean }[];
  const byName = new Map<string, { price: number; enabled: boolean }>(); const catalog = prods.map(p => ({ price: p.price, enabled: p.enabled, toks: new Set(norm(p.name)) }));
  for (const p of prods) byName.set(norm(p.name).join(" "), { price: p.price, enabled: p.enabled });
  const matchTitle = (title: string): number | null => { const tt = norm(title); if (!tt.length) return null; let best: any = null, tie = false; for (const c of catalog) { if (!c.enabled || !c.toks.size) continue; const inter = tt.filter(x => c.toks.has(x)).length; const score = inter / Math.max(tt.length, c.toks.size); if (!best || score > best.score) { best = { price: c.price, score }; tie = false; } else if (score === best.score) tie = true; } return best && best.score >= 0.6 && !tie ? best.price : null; };

  const rematch: Record<string, string> = JSON.parse(readFileSync(join(DL, "amazon-rematch.json"), "utf8"));
  const pt = ptMap();
  const rows = parseCsv(readFileSync(join(DL, "amazon-site-reconcile.csv"), "utf8")).slice(1);

  // Bhut SKUs the reconcile titles got wrong. Despite single-sounding stale titles
  // ("Bhut Jolokia (Yellow)"), the CCS.BHU.{C,G,P,W,Y} and CS.BHU.G listings are actually
  // 4-variety Ghost Pepper Collections and must price as a set (4 x $7.49 - $1.50 = $28.46),
  // not a single packet. Only CCS.BHU.B is a genuine single ($7.49). Pin all explicitly.
  const PRICE_OVERRIDE: Record<string, number> = {
    "CCS.BHU.C.1": 2846, "CCS.BHU.G1": 2846, "CS.BHU.G.1": 2846,
    "CCS.BHU.P.1": 2846, "CCS.BHU.W.1": 2846, "CCS.BHU.Y.1": 2846,
    "CCS.BHU.B.1": 749,
  };

  // Build candidate list: sku -> target site price (cents) from best available mapping.
  const cands: { sku: string; title: string; siteCents: number }[] = [];
  for (const r of rows) {
    const status = r[0], sku = (r[1] ?? "").trim(), title = r[2] ?? ""; if (!sku) continue;
    let siteCents: number | null = PRICE_OVERRIDE[sku] ?? null;
    if (status === "BOTH" && r[5]) siteCents = byName.get(norm(r[5]).join(" "))?.price ?? null; // SiteProduct name -> current DB price
    if (siteCents == null && rematch[sku]) siteCents = byName.get(norm(rematch[sku]).join(" "))?.price ?? null; // recovered match
    if (siteCents == null) siteCents = matchTitle(title); // conservative fuzzy on the Amazon title
    if (siteCents != null && siteCents > 0) cands.push({ sku, title, siteCents });
  }
  console.log(`reconcile rows with a resolvable site price: ${cands.length}. Checking live Amazon prices...`);

  const work: { sku: string; title: string; amz: number; site: number; type?: string }[] = [];
  let done = 0;
  for (const c of cands) {
    done++;
    const { price, type } = await livePrice(c.sku);
    if (price != null && price + MIN <= c.siteCents / 100) work.push({ sku: c.sku, title: c.title, amz: price, site: c.siteCents / 100, type: type ?? pt.get(c.sku) });
    if (done % 75 === 0) console.log(`  ${done}/${cands.length} (underpriced so far ${work.length})`);
    await new Promise(r => setTimeout(r, 110));
  }
  work.sort((a, b) => (b.site - b.amz) - (a.site - a.amz));
  writeFileSync(join(DL, "amazon-reprice-sweep.csv"), "sku,title,amazon_price,new_price_site,raise,type\n" + work.map(w => `"${w.sku}","${w.title.replace(/"/g, '""')}",${w.amz.toFixed(2)},${w.site.toFixed(2)},${(w.site - w.amz).toFixed(2)},${w.type ?? "?"}`).join("\n"));
  const uplift = work.reduce((s, w) => s + (w.site - w.amz), 0);
  console.log(`\nUNDERPRICED: ${work.length} listings. total per-unit uplift $${uplift.toFixed(2)}. worklist -> amazon-reprice-sweep.csv`);
  for (const w of work.slice(0, 20)) console.log(`  ${w.sku.padEnd(18)} $${w.amz.toFixed(2)} -> $${w.site.toFixed(2)}  ${w.title.slice(0, 50)}`);

  if (COMMIT) {
    console.log(`\nCommitting...`);
    let ok = 0, bad = 0;
    for (const w of work) {
      if (!w.type) { bad++; console.log(`  ${w.sku}: no product type, skip`); continue; }
      const res = await patch(w.sku, w.type, w.site, true);
      if (res.ok) ok++; else { bad++; console.log(`  ${w.sku}: ${res.status} ${JSON.stringify(res.errs).slice(0, 140)}`); }
      await new Promise(r => setTimeout(r, 160));
    }
    console.log(`\nCommitted: ${ok} repriced, ${bad} issues.`);
  } else {
    console.log(`\nReview amazon-reprice-sweep.csv, then re-run with --commit.`);
  }
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
