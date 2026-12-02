import "../migrate/env";
import { db, sql } from "../src/index";
import { writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// Cost-aware packet policy (mirrors apps/storefront/src/lib/packet-policy.ts).
const BUDGET = 50, MINS = 10, MAXS = 35, TIERS = [10,15,20,25,30,35];
const recSeeds = (c1000: number) => { const raw = BUDGET / (c1000/1000); let r = MINS; for (const t of TIERS) if (raw >= t) r = t; return Math.max(MINS, Math.min(MAXS, r)); };

const SPG: Record<string, number> = {
  pepper: 130, tomato: 300, tomatillo: 600, eggplant: 250, herb: 500, basil: 600, flower: 300, lettuce: 800,
  bean: 3, pea: 3, "sweet pea": 8, "hyacinth bean": 1.5, corn: 4, squash: 7, pumpkin: 5, gourd: 5,
  cucumber: 35, melon: 30, watermelon: 25, okra: 18, sunflower: 20, nasturtium: 7, castor: 2,
  carrot: 800, onion: 250, beet: 55, radish: 90, celery: 2500, celeriac: 2500, arugula: 550,
  spinach: 90, kale: 300, broccoli: 350, cabbage: 300,
};
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(pepper|peppers|tomato|tomatoes|chile|chili|chilli|seeds?|organic|f1|hybrid|op|hot|sweet|the|a)\b/g, " ")
  .replace(/\s+/g, " ").trim();

// Species fallback: we and the vendors often carry DIFFERENT cultivars of the same
// herb/flower/veg, so exact-name matching misses them. Within a species, bulk seed
// cost is similar, so the cheapest same-species bulk offering is a sound cost proxy.
const SPECIES = ["ground cherry", "sweet pea", "hyacinth bean", "bells of ireland", "morning glory",
  "basil", "cilantro", "coriander", "dill", "oregano", "thyme", "sage", "spearmint", "peppermint", "mint", "parsley", "rosemary", "lavender", "fennel", "chamomile", "stevia", "cumin", "anise", "marjoram", "tarragon", "chive", "catnip", "borage",
  "marigold", "zinnia", "sunflower", "cosmos", "nasturtium", "poppy", "calendula", "aster", "celosia", "amaranth", "columbine", "pansy", "viola", "milkweed", "castor", "cockscomb", "pincushion", "blazingstar", "primrose", "hollyhock", "snapdragon", "salvia", "gomphrena", "drumstick",
  "cucumber", "celeriac", "celery", "carrot", "corn", "squash", "eggplant", "watermelon", "melon", "arugula", "lettuce", "kale", "radish", "beet", "spinach", "broccoli", "cabbage", "onion", "okra", "pumpkin", "gourd", "tomatillo", "bean", "pea"];
const speciesOf = (s: string): string | null => { const n = s.toLowerCase(); for (const sp of SPECIES) if (new RegExp(`\\b${sp}\\b`).test(n)) return sp; return null; };
const STRIPE = 0.029, FIXED = 30, PKG = 30;
const marginPct = (price: number, cost: number) => price > 0 ? (price - (cost + PKG + FIXED + Math.round(price*STRIPE))) / price : 0;

async function main() {
  const apply = process.argv.includes("--apply");
  const prods = (await db.execute(sql`
    select p.id, v.id vid, p.name, coalesce(p.price_from_cents,v.price_cents,0)::int price, v.cost_cents, v.seed_count, p.organic
    from products p join variants v on v.product_id=p.id
    where p.enabled=true`)) as any[];
  const offs = (await db.execute(sql`select variety, crop, seed_count, weight_grams, seeds_per_gram, price_cents, vendor_id from vendor_offerings where in_stock=true and untreated=true`)) as any[];
  const vendors = Object.fromEntries((await db.execute(sql`select id, name from vendors`) as any[]).map((v:any)=>[v.id, v.name]));
  const cost1000 = (o: any) => { let sc = o.seed_count; if (!sc && o.weight_grams>0) { const spg = o.seeds_per_gram || SPG[speciesOf(o.variety)||""] || SPG[o.crop] || 150; sc = Math.round(o.weight_grams*spg); } if (!sc || sc < 500) return null; return { c: Math.round(o.price_cents*1000/sc), v: o.vendor_id }; };
  const byKey: Record<string, {c:number;v:string}[]> = {};
  const bySpecies: Record<string, {c:number;v:string}[]> = {};
  for (const o of offs) { const r = cost1000(o); if (!r) continue; (byKey[norm(o.variety)]=byKey[norm(o.variety)]||[]).push(r); const sp = speciesOf(o.variety); if (sp) (bySpecies[sp]=bySpecies[sp]||[]).push(r); }

  const rows: string[] = ["product,match_type,current_price,current_cost,bulk_vendor,bulk_cost_per_1000,cost_per_seed,current_seeds,recommended_seeds,cogs_now,cogs_recommended,margin_now_pct,margin_recommended_pct"];
  const updates: {vid:string; name:string; old:number|null; nc:number}[] = [];
  let matched = 0, speciesMatched = 0;
  for (const p of prods) {
    let cand = byKey[norm(p.name)]; let matchType = "exact";
    if (!cand?.length) { const sp = speciesOf(p.name); if (sp && bySpecies[sp]?.length) { cand = bySpecies[sp]; matchType = "species"; } }
    if (!cand?.length) continue;
    matched++; if (matchType === "species") speciesMatched++;
    const best = cand.reduce((a,b)=> b.c < a.c ? b : a);
    const c1000 = best.c, perSeed = c1000/1000;
    const curSeeds = p.seed_count || 0;
    const rec = recSeeds(c1000);
    const cogsNow = curSeeds > 0 ? Math.round(c1000*curSeeds/1000) : Math.round(c1000*rec/1000);
    const cogsRec = Math.round(c1000*rec/1000);
    rows.push([JSON.stringify(p.name), matchType, (p.price/100).toFixed(2), p.cost_cents!=null?(p.cost_cents/100).toFixed(2):"", JSON.stringify(vendors[best.v]||""), (c1000/100).toFixed(2), (perSeed/100).toFixed(4), curSeeds||"", rec, (cogsNow/100).toFixed(2), (cogsRec/100).toFixed(2), Math.round(marginPct(p.price,cogsNow)*100), Math.round(marginPct(p.price,cogsRec)*100)].join(","));
    if (curSeeds > 0) updates.push({ vid: p.vid, name: p.name, old: p.cost_cents, nc: cogsNow });
  }
  const outDir = join(homedir(), "Downloads");
  writeFileSync(join(outDir, "wayland-packet-pricing.csv"), rows.join("\n"));
  // backup current costs for the rows we would change
  const bk = ["variant_id,product,old_cost_cents"].concat(updates.map(u=>`${u.vid},${JSON.stringify(u.name)},${u.old??""}`));
  writeFileSync(join(outDir, "wayland-cost-backup.csv"), bk.join("\n"));
  console.log(`Matched ${matched} products to a bulk source (of ${prods.length}); ${speciesMatched} via species fallback.`);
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
