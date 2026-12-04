import "../migrate/env";
import { db, sql } from "../src/index";
import Anthropic from "@anthropic-ai/sdk";
import { normalizeSeedCount, costPer1000Cents } from "../../../apps/storefront/src/lib/sourcing-math";

/**
 * Bundle SUGGESTION engine (proposals only; writes nothing). Pairs a hard-to-find
 * or thin-margin HERO variety with cheap, high-margin COMPLEMENTS into themed
 * collections (cuisine / use / heat), so the blended margin clears the 65% floor
 * even when the hero alone is thin or rare. Claude composes the themed groupings
 * (it knows cuisines, heat, and companion use); we compute price + margin here so
 * the economics are exact.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/suggest-bundles.ts
 *   Requires ANTHROPIC_API_KEY + DATABASE_URL.
 */

const MODEL = "claude-opus-4-8";
const TARGET = 0.80;
const RARE_HEROES = ["Aji Amarillo", "Japones", "Mirasol", "Malagueta", "Apocalypse Scorpion", "Brazilian Starfish", "Habanero Golden", "Manzano Orange"];
const RARE_EST_COST = 350; // typical rare-chile retail packet cost to us, cents

type Prod = { id: string; name: string; cat: string; price: number | null; cost: number | null; margin: number | null; est?: boolean };

function nicePrice(costCents: number): number {
  const raw = costCents / (1 - TARGET);        // price that yields exactly TARGET
  return Math.max(Math.ceil(raw / 100) * 100 - 1, 499); // round up to $X.99, floor $4.99
}

async function catalog(): Promise<Prod[]> {
  const prods = (await db.execute(sql`
    select p.id, p.name,
      coalesce(p.price_from_cents,(select min(price_cents) from variants v where v.product_id=p.id)) price,
      coalesce((select max(seed_count) from variants v where v.product_id=p.id and seed_count is not null),25) packet_seeds,
      coalesce((select c.name from product_categories pc join categories c on c.id=pc.category_id where pc.product_id=p.id limit 1),'') cat
    from products p where p.enabled=true and p.kind='seed'`)) as unknown as
    { id: string; name: string; price: number | null; packet_seeds: number; cat: string }[];
  const offs = (await db.execute(sql`select product_id, price_cents, seed_count, weight_grams, seeds_per_gram, crop from vendor_offerings where product_id is not null and untreated=true`)) as unknown as
    { product_id: string; price_cents: number; seed_count: number | null; weight_grams: number | null; seeds_per_gram: number | null; crop: string | null }[];
  const per1000 = new Map<string, number>();
  for (const o of offs) { const s = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop }); const c = costPer1000Cents(o.price_cents, s); if (c == null) continue; const cur = per1000.get(o.product_id); if (cur == null || c < cur) per1000.set(o.product_id, c); }
  return prods.map((p) => {
    const per = per1000.get(p.id);
    const cost = per != null ? Math.round((per / 1000) * p.packet_seeds) : null;
    const margin = cost != null && p.price ? (p.price - cost) / p.price : null;
    return { id: p.id, name: p.name, cat: p.cat, price: p.price, cost, margin };
  });
}

async function main() {
  const all = await catalog();
  const byName = (n: string) => all.find((p) => p.name.toLowerCase().includes(n.toLowerCase()));

  // Heroes: thin-margin sourced items + the rare orphans (estimated packet cost).
  const thin = all.filter((p) => p.margin != null && p.margin < TARGET).sort((a, b) => (a.margin ?? 1) - (b.margin ?? 1)).slice(0, 40);
  const rare: Prod[] = RARE_HEROES.map((n) => byName(n)).filter((p): p is Prod => !!p).map((p) => ({ ...p, cost: p.cost ?? RARE_EST_COST, est: p.cost == null }));
  const heroes = [...new Map([...rare, ...thin].map((p) => [p.id, p])).values()];

  // Complements: cheap, high-margin, priced.
  const comps = all.filter((p) => p.margin != null && p.margin >= 0.85 && (p.cost ?? 999) <= 50 && p.price).sort((a, b) => (a.cost ?? 0) - (b.cost ?? 0)).slice(0, 70);

  const ref = new Map<string, Prod>();
  const heroLines = heroes.map((p, i) => { const r = `H${i + 1}`; ref.set(r, p); return `${r}: ${p.name} [${p.cat}] cost $${((p.cost ?? 0) / 100).toFixed(2)}${p.est ? " (est, rare)" : ""}`; });
  const compLines = comps.map((p, i) => { const r = `C${i + 1}`; ref.set(r, p); return `${r}: ${p.name} [${p.cat}] cost $${((p.cost ?? 0) / 100).toFixed(2)}`; });

  const SYSTEM = "You are an expert seed-shop merchandiser. Compose themed seed COLLECTIONS, each led by one HERO variety (a hard-to-find or thin-margin item) paired with 2 to 4 COMPLEMENTS that genuinely belong together. Theme each by one of: cuisine (e.g. Peruvian, Mexican/Mole, Thai, Italian), use (Fresh Salsa, Hot Sauce, Pickling, Herbal Tea, Pollinator), or heat level. Complements must make real culinary/horticultural sense with the hero and theme, not random fillers. Use ONLY the provided H#/C# refs. Give each a punchy sellable name. No em-dashes anywhere.";
  const USER = `Compose about 18 collections spanning all three theme types (cuisine, use, heat). Prefer using the rare heroes. Each: 1 hero + 2 to 4 complements.\n\nHEROES:\n${heroLines.join("\n")}\n\nCOMPLEMENTS:\n${compLines.join("\n")}`;

  const SCHEMA = { type: "object", additionalProperties: false, properties: { bundles: { type: "array", items: { type: "object", additionalProperties: false, properties: { name: { type: "string" }, themeType: { type: "string", enum: ["cuisine", "use", "heat"] }, theme: { type: "string" }, hero: { type: "string" }, complements: { type: "array", items: { type: "string" } }, rationale: { type: "string" } }, required: ["name", "themeType", "theme", "hero", "complements", "rationale"] } } }, required: ["bundles"] } as const;

  console.log(`Heroes: ${heroes.length} (incl ${rare.length} rare), complements: ${comps.length}. Asking Claude...`);
  const stream = (new Anthropic()).messages.stream({
    model: MODEL, max_tokens: 8000, thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: USER }],
  });
  const resp = await stream.finalMessage();
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("no content");
  const out = JSON.parse(block.text) as { bundles: { name: string; themeType: string; theme: string; hero: string; complements: string[]; rationale: string }[] };

  const apply = process.argv.includes("--apply");
  const computed = out.bundles.map((b) => {
    const hero = ref.get(b.hero); const comps2 = b.complements.map((c) => ref.get(c)).filter((p): p is Prod => !!p);
    if (!hero) return null;
    const parts = [hero, ...comps2];
    const cost = parts.reduce((s, p) => s + (p.cost ?? 0), 0);
    const price = nicePrice(cost);
    return { ...b, hero, comps: comps2, parts, cost, price, margin: (price - cost) / price };
  }).filter((b): b is NonNullable<typeof b> => !!b);

  for (const b of computed) {
    console.log(`\n[${b.themeType}/${b.theme}] ${b.name}  ->  $${(b.price / 100).toFixed(2)}  (cost $${(b.cost / 100).toFixed(2)}, margin ${(b.margin * 100).toFixed(0)}%)`);
    console.log(`   HERO: ${b.hero.name}${b.hero.est ? " (rare, est cost)" : ""}  +  ${b.comps.map((p) => p.name).join(", ")}`);
    console.log(`   ${b.rationale}`);
  }

  if (!apply) { console.log(`\n(${computed.length} proposals; pass --apply to create them as DISABLED draft bundle products)`); process.exit(0); }

  await db.execute(sql`create table if not exists bundle_components (
    id uuid primary key default gen_random_uuid(),
    bundle_product_id uuid not null references products(id) on delete cascade,
    component_product_id uuid not null references products(id) on delete cascade,
    quantity int not null default 1, position int not null default 0)`);

  const slugify = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  let created = 0;
  for (const b of computed) {
    let slug = slugify(b.name); let i = 1;
    while (((await db.execute(sql`select 1 from products where slug = ${slug} limit 1`)) as unknown[]).length) slug = `${slugify(b.name)}-${++i}`;
    const items = b.parts.map((p) => `<li>${p.name}</li>`).join("");
    const desc = `<p>${b.rationale}</p><p><strong>In this collection:</strong></p><ul>${items}</ul>`;
    const pid = (await db.execute(sql`
      insert into products (sku, name, slug, kind, short_description, description, price_from_cents, enabled)
      values (${"BUNDLE-" + slug.toUpperCase()}, ${b.name}, ${slug}, 'seed', ${`${b.themeType}: ${b.theme}`}, ${desc}, ${b.price}, false)
      returning id`) as unknown as { id: string }[])[0].id;
    await db.execute(sql`insert into variants (product_id, sku, name, price_cents, cost_cents, stock) values (${pid}, ${"BUNDLE-" + slug.toUpperCase()}, 'Default', ${b.price}, ${b.cost}, 0)`);
    await db.execute(sql`insert into bundle_components (bundle_product_id, component_product_id, quantity, position) values ${sql.join(b.parts.map((p, idx) => sql`(${pid}, ${p.id}, 1, ${idx})`), sql`, `)}`);
    created++;
  }
  console.log(`\nAPPLIED: created ${created} DISABLED draft bundle products (review + enable in admin).`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
