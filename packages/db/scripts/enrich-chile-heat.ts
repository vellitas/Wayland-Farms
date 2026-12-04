import "../migrate/env";
import { db, sql } from "../src/index";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Classify each chile product's heat with Claude and store it on products.attributes
 * (heatLevel + shuLow/shuHigh as strings, merged in, so existing attributes survive).
 * One structured call for the whole set. Powers the chile heat filter/badges.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/enrich-chile-heat.ts [--apply]
 *   Requires ANTHROPIC_API_KEY.
 */

const MODEL = "claude-opus-4-8";
const LEVELS = ["mild", "medium", "hot", "very_hot", "superhot"] as const;

async function main() {
  const apply = process.argv.includes("--apply");
  const rows = (await db.execute(sql`
    select distinct p.id, p.name from products p
    join product_categories pc on pc.product_id = p.id
    join categories c on c.id = pc.category_id
    where p.enabled = true and c.name ilike 'chile'
    order by p.name`)) as unknown as { id: string; name: string }[];
  console.log(`${apply ? "APPLY" : "DRY RUN"}: classifying ${rows.length} chiles...`);

  const SCHEMA = { type: "object", additionalProperties: false, properties: { items: { type: "array", items: { type: "object", additionalProperties: false, properties: {
    i: { type: "integer" }, level: { type: "string", enum: [...LEVELS] }, shuLow: { type: "integer" }, shuHigh: { type: "integer" },
  }, required: ["i", "level", "shuLow", "shuHigh"] } } }, required: ["items"] } as const;

  const list = rows.map((r, i) => `${i}: ${r.name}`).join("\n");
  const SYSTEM = "You are a chile pepper expert. For each pepper, give its heat: a level bucket (mild <1k SHU, medium 1k-15k, hot 15k-100k, very_hot 100k-350k, superhot >350k) and a realistic Scoville SHU low/high range for that cultivar. Use your knowledge of named cultivars. If a product is sweet/no heat, use mild with shuLow 0. Return one entry per index.";
  const stream = (new Anthropic()).messages.stream({
    model: MODEL, max_tokens: 12000, thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Classify these peppers:\n${list}` }],
  });
  const resp = await stream.finalMessage();
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("no content");
  const out = JSON.parse(block.text) as { items: { i: number; level: string; shuLow: number; shuHigh: number }[] };

  let updated = 0;
  for (const it of out.items) {
    const p = rows[it.i];
    if (!p) continue;
    if (updated < 12) console.log(`   ${p.name.slice(0, 40).padEnd(41)} ${it.level.padEnd(9)} ${it.shuLow}-${it.shuHigh} SHU`);
    if (apply) {
      await db.execute(sql`update products set attributes = coalesce(attributes, '{}'::jsonb) || jsonb_build_object('heatLevel', ${it.level}::text, 'shuLow', ${String(it.shuLow)}::text, 'shuHigh', ${String(it.shuHigh)}::text), updated_at = now() where id = ${p.id}`);
      updated++;
    }
  }
  console.log(`${apply ? `Applied heat to ${updated} chiles.` : `Would classify ${out.items.length} (pass --apply to write).`}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
