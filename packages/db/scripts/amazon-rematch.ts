/**
 * Recover DB matches for the Amazon-only listings (the reconcile missed them on exact
 * normalized-title match). Fuzzy best-match each to a waylandfarms.com product so the
 * content generator has real source data. Writes amazon-rematch.csv + amazon-rematch.json
 * (sku -> db product name) for confident matches.
 *   pnpm --filter @wayland/db exec tsx scripts/amazon-rematch.ts
 */
import "../migrate/env";
import { db, sql } from "../src/index";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
const DL = join(process.env.HOME!, "Downloads");

function parseCsv(t: string): string[][] { const R: string[][] = []; let r: string[] = [], c = "", q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ",") { r.push(c); c = ""; } else if (ch === "\n" || ch === "\r") { if (c !== "" || r.length) { r.push(c); R.push(r); r = []; c = ""; } if (ch === "\r" && t[i + 1] === "\n") i++; } else c += ch; } if (c !== "" || r.length) { r.push(c); R.push(r); } return R; }
const STOP = new Set("the a of to in for with seeds seed wayland chiles grown ships ship usa us made new non gmo organic heirloom untreated open pollinated pack packet bulk oz ct pcs count qty and".split(" "));
const toks = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)));
function score(a: Set<string>, b: Set<string>): number { if (!a.size || !b.size) return 0; let inter = 0; for (const x of a) if (b.has(x)) inter++; return inter / Math.min(a.size, b.size); }

async function main() {
  const recon = parseCsv(readFileSync(join(DL, "amazon-site-reconcile.csv"), "utf8")).slice(1).filter((r) => r[0] === "AMAZON_ONLY" && r[1]);
  const prods = (await db.execute(sql`select name from products where enabled = true`)) as any[];
  const dbList = prods.map((p) => ({ name: p.name as string, t: toks(p.name) }));

  const out: string[][] = [["AmazonSKU", "AmazonTitle", "BestDBMatch", "Score", "Confident"]];
  const map: Record<string, string> = {}; let confident = 0;
  for (const r of recon) {
    const at = toks(r[2] ?? ""); let best: any = null;
    for (const d of dbList) { const s = score(at, d.t); if (!best || s > best.s) best = { d, s }; }
    const inter = best ? [...at].filter((x) => best.d.t.has(x)).length : 0;
    const ok = best && best.s >= 0.6 && inter >= 2;
    if (ok) { confident++; map[r[1]!] = best.d.name; }
    out.push([r[1]!, r[2] ?? "", best?.d.name ?? "", best ? best.s.toFixed(2) : "0", ok ? "yes" : ""]);
  }
  out.sort((a, b) => (b[4] === "yes" ? 1 : 0) - (a[4] === "yes" ? 1 : 0) || parseFloat(b[3]!) - parseFloat(a[3]!));
  writeFileSync(join(DL, "amazon-rematch.csv"), out.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));
  writeFileSync(join(DL, "amazon-rematch.json"), JSON.stringify(map, null, 1));
  console.log(`Amazon-only listings: ${recon.length}`);
  console.log(`Recovered a confident DB match: ${confident} -> amazon-rematch.json (review amazon-rematch.csv)`);
  console.log(`Still unmatched (generate from title + variety knowledge): ${recon.length - confident}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
