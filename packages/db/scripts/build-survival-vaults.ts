/**
 * Build the big-ticket "survival seed vault" bundles as DRAFTS (enabled=false).
 * Claude composes each vault from our real in-stock food-crop catalog, selecting ONLY
 * varieties it is confident are open-pollinated or heirloom (seed-saving is the whole
 * value prop; F1 hybrids are excluded). We compute cost/margin exactly and create the
 * bundle product + variant + components, then tag pollination on the varieties used.
 * Nothing is enabled or priced for sale beyond the draft price. Review in /admin/bundles.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/build-survival-vaults.ts [--commit]
 */
import "../migrate/env";
import { db, sql } from "../src/index";
import { getCostMap } from "../../../apps/storefront/src/lib/bundles";
import Anthropic from "@anthropic-ai/sdk";

const COMMIT = process.argv.includes("--commit");
const MODEL = "claude-opus-4-8";
const client = new Anthropic();

const FOOD_CATS = ["Tomato","Chile","Beans","Herbs","Cucumber","Squash","Corn","Asian & Mustard Greens","Eggplant","Carrot","Kale","Melon","Tomatillo","Celery","Cabbage","Beet","Cauliflower","Chard","Kohlrabi","Collard","Brussels Sprouts","Broccoli","Arugula","Leafy Vegetables","Artichoke"];

const VAULTS = [
  { key: "homestead", name: "Homestead Survival Seed Vault", price: 3999, theme: "30+ heirloom vegetables and herbs for a self-reliant garden", target: 30, note: "Broad staple vegetables plus core culinary herbs. A balanced everyday survival garden." },
  { key: "deluxe", name: "Deluxe Survival Seed Vault", price: 6999, theme: "40+ open-pollinated varieties: the complete seed-saving larder", target: 40, note: "Everything in Homestead plus roots, brassicas, and extra herbs. The widest coverage." },
  { key: "heat_sustenance", name: "Heat & Sustenance Survival Vault", price: 4999, theme: "Staple vegetables plus a serious heirloom chile section", target: 30, note: "Our differentiator: a full survival veg base plus a strong set of heirloom chiles for flavor, preservation, and trade value." },
];

const SCHEMA = { type: "object", additionalProperties: false, properties: Object.fromEntries(VAULTS.map(v => [v.key, {
  type: "object", additionalProperties: false, properties: {
    intro: { type: "string" },
    picks: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      idx: { type: "integer" },
      pollination: { type: "string", enum: ["open_pollinated", "heirloom"] },
    }, required: ["idx", "pollination"] } },
  }, required: ["intro", "picks"],
}])), required: VAULTS.map(v => v.key) } as const;

const SYSTEM = `You are composing premium "survival seed vault" collections for Wayland Farms, a seed store known for rare and heirloom varieties with deep chile expertise. These are big-ticket emergency/self-reliance kits whose entire value proposition is that the buyer can SAVE SEED year to year. That means every variety MUST be open-pollinated or heirloom. NEVER include an F1 hybrid. If you are not confident a given variety is open-pollinated or heirloom, DO NOT include it. Err strongly toward exclusion; a smaller correct vault beats a padded one with a hybrid in it.
Guidance:
- Choose only from the numbered candidate list the user provides, by idx. Never invent varieties.
- Build a balanced survival garden: prioritize calorie and staple crops (beans, corn, squash, tomato, cucumber, carrot, beet, brassicas, greens) and round out with core culinary/medicinal herbs.
- Classify each pick as "heirloom" (named historic variety) or "open_pollinated" (OP but not necessarily a historic heirloom). Use "heirloom" only when the variety is a well-established named heirloom.
- Do not duplicate the same variety within one vault.
- intro: 2 to 3 sentences, premium and practical, no hype, NO em-dashes, positioning the vault for a self-reliant grower. Make no medical claims and no germination/yield guarantees.`;

async function main() {
  const cm = await getCostMap();
  const rows = (await db.execute(sql`
    select p.id, p.name,
      coalesce((select c.name from product_categories pc join categories c on c.id=pc.category_id where pc.product_id=p.id limit 1),'') cat
    from products p
    where p.enabled=true and p.kind='seed' and p.sku not like 'BUNDLE-%'
      and lower(p.name) not like '%hybrid%' and p.name not like '% F1%'
      and exists (select 1 from variants v where v.product_id=p.id and v.stock>0)
      and exists (select 1 from product_categories pc join categories c on c.id=pc.category_id where pc.product_id=p.id and c.name in (${sql.join(FOOD_CATS.map(x => sql`${x}`), sql`, `)}))
    order by cat, p.name`)) as unknown as { id: string; name: string; cat: string }[];

  const cand = rows.map((r, i) => ({ idx: i, ...r, cost: cm.get(r.id) ?? null }));
  const listing = cand.map(c => `${c.idx}: ${c.name} [${c.cat}]`).join("\n");
  console.log(`candidates: ${cand.length} food-crop varieties in stock\n`);

  const user = `Candidate varieties (idx: name [category]):\n\n${listing}\n\nCompose these vaults (target variety counts are guidance, prioritize correctness over hitting the number):\n` +
    VAULTS.map(v => `- ${v.key}: "${v.name}" (~${v.target} varieties). ${v.note}`).join("\n");

  const stream = client.messages.stream({ model: MODEL, max_tokens: 8000, thinking: { type: "adaptive" }, output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } }, system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: user }] });
  const resp = await stream.finalMessage();
  const block = resp.content.find(b => b.type === "text"); if (!block || block.type !== "text") throw new Error("no content");
  const out = JSON.parse(block.text) as Record<string, { intro: string; picks: { idx: number; pollination: string }[] }>;

  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const pollTag = new Map<string, string>(); // componentId -> pollination

  for (const v of VAULTS) {
    const sel = out[v.key];
    // validate + dedupe idx, keep only known candidates
    const seen = new Set<number>();
    const picks = sel.picks.filter(p => cand[p.idx] && !seen.has(p.idx) && seen.add(p.idx));
    const comps = picks.map(p => ({ id: cand[p.idx].id, name: cand[p.idx].name, cat: cand[p.idx].cat, cost: cand[p.idx].cost ?? 0, poll: p.pollination }));
    const cost = comps.reduce((s, c) => s + c.cost, 0);
    const margin = (v.price - cost) / v.price;
    for (const c of comps) pollTag.set(c.id, c.poll);

    const byCat = new Map<string, string[]>();
    for (const c of comps) (byCat.get(c.cat) ?? byCat.set(c.cat, []).get(c.cat)!).push(c.name);
    console.log(`\n=== ${v.name}  $${(v.price/100).toFixed(2)} | COGS $${(cost/100).toFixed(2)} | margin ${(margin*100).toFixed(0)}% | ${comps.length} varieties ===`);
    for (const [cat, names] of [...byCat].sort()) console.log(`  ${cat} (${names.length}): ${names.join(", ")}`);

    if (!COMMIT) continue;

    const slug = slugify(v.name);
    const sku = "BUNDLE-" + slug.toUpperCase();
    const itemsHtml = [...byCat].sort().map(([cat, names]) => `<li><strong>${cat}:</strong> ${names.join(", ")}</li>`).join("");
    const desc = `<p>${sel.intro}</p><p><strong>Inside this vault (${comps.length} open-pollinated varieties):</strong></p><ul>${itemsHtml}</ul><p>Every variety is open-pollinated or heirloom, so you can save seed from your harvest and plant again next season.</p>`;
    const existing = (await db.execute(sql`select id from products where sku=${sku} limit 1`)) as unknown as { id: string }[];
    let pid: string;
    if (existing.length) {
      pid = existing[0].id;
      await db.execute(sql`update products set name=${v.name}, slug=${slug}, short_description=${v.theme}, description=${desc}, price_from_cents=${v.price}, enabled=false, updated_at=now() where id=${pid}`);
      await db.execute(sql`update variants set price_cents=${v.price}, cost_cents=${cost}, updated_at=now() where product_id=${pid}`);
      await db.execute(sql`delete from bundle_components where bundle_product_id=${pid}`);
    } else {
      pid = ((await db.execute(sql`insert into products (sku, name, slug, kind, short_description, description, price_from_cents, enabled) values (${sku}, ${v.name}, ${slug}, 'seed', ${v.theme}, ${desc}, ${v.price}, false) returning id`)) as unknown as { id: string }[])[0].id;
      await db.execute(sql`insert into variants (product_id, sku, name, price_cents, cost_cents, stock) values (${pid}, ${sku}, 'Default', ${v.price}, ${cost}, 0)`);
    }
    await db.execute(sql`insert into bundle_components (bundle_product_id, component_product_id, quantity, position) values ${sql.join(comps.map((c, i) => sql`(${pid}, ${c.id}, 1, ${i})`), sql`, `)}`);
    console.log(`  -> ${existing.length ? "updated" : "created"} draft ${sku}`);
  }

  if (COMMIT) {
    // Tag pollination on the varieties used (only these; conservative, no catalog-wide guessing).
    let tagged = 0;
    for (const [id, poll] of pollTag) {
      await db.execute(sql`update products set pollination=${poll}::pollination_type, updated_at=now() where id=${id} and pollination is null`);
      tagged++;
    }
    console.log(`\ntagged pollination on ${pollTag.size} varieties used across vaults.`);
  } else {
    console.log(`\n(dry-run: no writes. re-run with --commit to create drafts and tag pollination.)`);
  }
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
