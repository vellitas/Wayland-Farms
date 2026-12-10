/**
 * Generate standardized listing content for DB-matched Amazon listings, in the
 * approved Wayland Chiles voice, using ONLY our real variety data. Writes a batch file
 * that the dry-run runner (amazon-listing-content.ts --file=...) then validates.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-listing-generate.ts [--limit=25] [--offset=0] [--out=listing-content-b2.json]
 */
import "../migrate/env";
import { db, sql } from "../src/index";
import Anthropic from "@anthropic-ai/sdk";
import { config } from "dotenv";
import { execSync } from "child_process";
import { readFileSync, writeFileSync, readdirSync, statSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const DL = join(process.env.HOME!, "Downloads"), ROOT = join(process.env.HOME!, "wayland-farms");
for (const p of [join(ROOT, "apps/storefront/.env.local"), join(ROOT, "apps/storefront/.env")]) config({ path: p, override: false });
const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const LIMIT = Number(arg("limit", "25")), OFFSET = Number(arg("offset", "0")), OUT = arg("out", "listing-content-b2.json");
const DONE = new Set(["FBA.US.WC-CCS.CR", "FBA.US.CAS.ANAG.1", "FBA.CAS.PPR", "FBA.US.CAS.JIM.1", "FBA.CAS.CHIB", "FBA.CCS.AJID.II", "FBA.ZMS.AZT", "W-CAS.HUNB.1", "SLS.PURB.1", "SLS.AMI.1"]);

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\(red\)/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\b(seeds?|seed|organic|heirloom|non|gmo|untreated|wayland|chiles|chile|chili|pepper|peppers|grown|in|ships?|the|usa|us|and|a|of|variety|pack|\d+)\b/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
const stripHtml = (s: string) => (s || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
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

const client = new Anthropic();
const MODEL = "claude-opus-4-8";
const BULLET1 = "USA-GROWN, FAMILY FARM: Grown and shipped in the USA by Wayland Chiles, a small family seed farm in Florida. Untreated, non-GMO, open-pollinated seed.";
const SYSTEM = `You write Amazon listing copy for Wayland Chiles, a premium seed brand. Voice: authoritative, specific, confident, never hypey. Use ONLY the facts provided plus widely-known, uncontroversial facts about the named variety; never invent numbers (days, Scoville, size, counts) that are not given. Hard rules: never use em-dashes (use commas, periods, or parentheses); no promotional superlatives ("best", "#1", "amazing"), guarantees, or any URL/email/external link; US English.
Produce: item_name <= 75 characters, starting "Wayland Chiles " then the variety, type, and (only if a seed count is provided) ", N Seeds". title_differentiation (Item Highlights) <= 125 characters, one punchy line ending with "Untreated, non-GMO, USA family farm." when it fits. Exactly 5 bullets: bullet 1 MUST be verbatim: "${BULLET1}" ; bullet 2 ABOUT THE VARIETY: (character/flavor/use); bullet 3 GROW IT: (latin name, sun, zones/days if provided, basic timing); bullet 4 WHAT'S INCLUDED: (seed count if provided, resealable packet, planting guidance); bullet 5 SAVE AND REGROW: open-pollinated line. description: 2 to 4 sentences, variety-specific, NO farm boilerplate (that lives in bullet 1), no claims/links. keywords: a single space-separated string of backend search terms (<= 240 chars), no commas, no brand name, no words already dominating the title.`;
const SCHEMA = { type: "object", additionalProperties: false, required: ["item_name", "highlights", "bullets", "description", "keywords"], properties: { item_name: { type: "string" }, highlights: { type: "string" }, bullets: { type: "array", items: { type: "string" } }, description: { type: "string" }, keywords: { type: "string" } } };

async function generate(input: string): Promise<any> {
  const res = await client.messages.create({ model: MODEL, max_tokens: 2500, thinking: { type: "adaptive" }, output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } }, system: [{ type: "text", text: SYSTEM }], messages: [{ role: "user", content: input }] });
  const block = res.content.find((b) => b.type === "text"); if (!block || block.type !== "text") throw new Error("no output");
  return JSON.parse(block.text);
}

async function main() {
  const pt = productTypeMap();
  const prods = (await db.execute(sql`select name, latin_name, days_to_maturity, sun, hardiness_zones, short_description, description from products`)) as any[];
  const byKey = new Map<string, any>(); for (const p of prods) { const k = norm(p.name); if (k && !byKey.has(k)) byKey.set(k, p); }
  const byName = new Map<string, any>(); for (const p of prods) byName.set(p.name, p);
  const AMAZONONLY = process.argv.includes("--amazononly");
  const TITLEONLY = process.argv.includes("--titleonly"); // Amazon-only SKUs with NO catalog match
  const rematch: Record<string, string> = (AMAZONONLY || TITLEONLY) ? JSON.parse(readFileSync(join(DL, "amazon-rematch.json"), "utf8")) : {};
  const recon = parseCsv(readFileSync(join(DL, "amazon-site-reconcile.csv"), "utf8")).slice(1);
  const closed = new Set(parseCsv(readFileSync(join(DL, "amazon-close-now-skus.csv"), "utf8")).slice(1).map((r) => r[0]).filter(Boolean));

  const candidates = (TITLEONLY
    ? recon.filter((r) => r[0] === "AMAZON_ONLY" && r[1] && !rematch[r[1]!] && !closed.has(r[1]!) && !DONE.has(r[1]!) && pt.has(r[1]!)).map((r) => ({ sku: r[1]!, title: r[2] ?? "", p: null }))
    : AMAZONONLY
    ? recon.filter((r) => r[0] === "AMAZON_ONLY" && r[1] && rematch[r[1]!] && !closed.has(r[1]!) && !DONE.has(r[1]!) && pt.has(r[1]!)).map((r) => ({ sku: r[1]!, title: r[2] ?? "", p: byName.get(rematch[r[1]!]!) ?? null }))
    : recon.filter((r) => r[0] === "BOTH" && (r[6] ?? "") === "yes" && r[1] && !closed.has(r[1]!) && !DONE.has(r[1]!) && byKey.has(norm(r[2] ?? "")) && pt.has(r[1]!)).map((r) => ({ sku: r[1]!, title: r[2] ?? "", p: byKey.get(norm(r[2] ?? "")) })));
  const batch = candidates.slice(OFFSET, OFFSET + LIMIT);
  console.log(`${TITLEONLY ? "Site-less (title-only)" : AMAZONONLY ? "Amazon-only (recovered)" : "DB-matched"} candidates: ${candidates.length}. Generating ${batch.length} (offset ${OFFSET}).`);

  const out: any[] = [];
  for (const c of batch) {
    const { sku, title, p } = c as { sku: string; title: string; p: any };
    const countM = title.match(/(\d+)\s*(seeds|seed|ct|pcs)\b/i); const count = countM ? Number(countM[1]) : null;
    const sun = p ? (p.sun === "full_sun" ? "Full Sun" : p.sun === "partial_sun" ? "Partial Sun" : p.sun ? String(p.sun).replace(/_/g, " ") : "") : "";
    const input = `Variety: ${p?.name ?? title}\nLatin name: ${p?.latin_name ?? "unknown"}\nDays to maturity: ${p?.days_to_maturity ?? "unknown"}\nSun: ${sun || "unknown"}\nHardiness zones: ${p?.hardiness_zones ?? "unknown"}\nSeed count in this pack: ${count ?? "unknown (omit a count)"}\nSummary: ${p?.short_description ?? ""}\nExisting description: ${p ? stripHtml(p.description).slice(0, 700) : ""}\nCurrent Amazon title: ${title}`;
    try {
      const g = await generate(input);
      g.bullets[0] = BULLET1; // enforce the exact provenance bullet
      out.push({ sku, productType: pt.get(sku), ...g, sun, zone: p && p.hardiness_zones && /^[0-9]/.test(p.hardiness_zones) ? p.hardiness_zones : "" });
      console.log(`  ok ${sku.padEnd(18)} name=${g.item_name.length} hi=${g.highlights.length} ${g.item_name.slice(0, 48)}`);
    } catch (e) { console.log(`  FAIL ${sku}: ${(e as Error).message}`); }
    await new Promise((x) => setTimeout(x, 400));
  }
  writeFileSync(join(DL, OUT), JSON.stringify(out, null, 2));
  console.log(`\nWrote ${out.length} listings to ${OUT}. Dry-run: amazon-listing-content.ts --file=${OUT}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
