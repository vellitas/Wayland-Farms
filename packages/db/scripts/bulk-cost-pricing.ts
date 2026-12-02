import "../migrate/env";
import { db, sql } from "../src/index";
import { writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// Cost-aware packet policy (mirrors apps/storefront/src/lib/packet-policy.ts).
const BUDGET = 50, MINS = 10, MAXS = 35, TIERS = [10,15,20,25,30,35];
const recSeeds = (c1000: number) => { const raw = BUDGET / (c1000/1000); let r = MINS; for (const t of TIERS) if (raw >= t) r = t; return Math.max(MINS, Math.min(MAXS, r)); };

const SPG: Record<string, number> = { pepper: 130, tomato: 300 };
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|f1|hybrid|op|hot|sweet|the|a)\b/g, " ")
  .replace(/\s+/g, " ").trim();
const STRIPE = 0.029, FIXED = 30, PKG = 30;
const marginPct = (price: number, cost: number) => price > 0 ? (price - (cost + PKG + FIXED + Math.round(price*STRIPE))) / price : 0;

async function main() {
  const apply = process.argv.includes("--apply");
  const prods = (await db.execute(sql`
    select p.id, v.id vid, p.name, coalesce(p.price_from_cents,v.price_cents,0)::int price, v.cost_cents, v.seed_count, p.organic
    from products p join variants v on v.product_id=p.id
    where p.enabled=true and (lower(p.name) like '%pepper%' or lower(p.name) like '%chil%' or lower(p.name) like '%tomato%')`)) as any[];
  const offs = (await db.execute(sql`select variety, crop, seed_count, weight_grams, seeds_per_gram, price_cents, vendor_id from vendor_offerings where in_stock=true and untreated=true`)) as any[];
  const vendors = Object.fromEntries((await db.execute(sql`select id, name from vendors`) as any[]).map((v:any)=>[v.id, v.name]));
  const cost1000 = (o: any) => { let sc = o.seed_count; if (!sc && o.weight_grams>0) sc = Math.round(o.weight_grams*(o.seeds_per_gram||SPG[o.crop]||150)); if (!sc || sc < 500) return null; return { c: Math.round(o.price_cents*1000/sc), v: o.vendor_id }; };
  const byKey: Record<string, {c:number;v:string}[]> = {};
  for (const o of offs) { const r = cost1000(o); if (!r) continue; const k = norm(o.variety); (byKey[k]=byKey[k]||[]).push(r); }

  const rows: string[] = ["product,current_price,current_cost,bulk_vendor,bulk_cost_per_1000,cost_per_seed,current_seeds,recommended_seeds,cogs_now,cogs_recommended,margin_now_pct,margin_recommended_pct"];
  const updates: {vid:string; name:string; old:number|null; nc:number}[] = [];
  let matched = 0;
  for (const p of prods) {
    const k = norm(p.name); const cand = byKey[k]; if (!cand?.length) continue;
    matched++;
    const best = cand.reduce((a,b)=> b.c < a.c ? b : a);
    const c1000 = best.c, perSeed = c1000/1000;
    const curSeeds = p.seed_count || 0;
    const rec = recSeeds(c1000);
    const cogsNow = curSeeds > 0 ? Math.round(c1000*curSeeds/1000) : Math.round(c1000*rec/1000);
    const cogsRec = Math.round(c1000*rec/1000);
    rows.push([JSON.stringify(p.name), (p.price/100).toFixed(2), p.cost_cents!=null?(p.cost_cents/100).toFixed(2):"", JSON.stringify(vendors[best.v]||""), (c1000/100).toFixed(2), (perSeed/100).toFixed(4), curSeeds||"", rec, (cogsNow/100).toFixed(2), (cogsRec/100).toFixed(2), Math.round(marginPct(p.price,cogsNow)*100), Math.round(marginPct(p.price,cogsRec)*100)].join(","));
    if (curSeeds > 0) updates.push({ vid: p.vid, name: p.name, old: p.cost_cents, nc: cogsNow });
  }
  const outDir = join(homedir(), "Downloads");
  writeFileSync(join(outDir, "wayland-packet-pricing.csv"), rows.join("\n"));
  // backup current costs for the rows we would change
  const bk = ["variant_id,product,old_cost_cents"].concat(updates.map(u=>`${u.vid},${JSON.stringify(u.name)},${u.old??""}`));
  writeFileSync(join(outDir, "wayland-cost-backup.csv"), bk.join("\n"));
  console.log(`Matched ${matched} crop products to a bulk source (of ${prods.length}).`);
  console.log(`Wrote ~/Downloads/wayland-packet-pricing.csv (review) and wayland-cost-backup.csv (${updates.length} rows).`);
  if (apply) {
    for (const u of updates) await db.execute(sql`update variants set cost_cents=${u.nc}, updated_at=now() where id=${u.vid}`);
    console.log(`APPLIED: corrected cost_cents on ${updates.length} variants from bulk (at current seed counts).`);
  } else {
    console.log("Dry run. Re-run with --apply to write corrected costs.");
  }
  process.exit(0);
}
main().catch(e=>{console.error(e);process.exit(1);});
