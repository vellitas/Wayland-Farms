import "./env";
import { db, schema } from "../src/index";
import { eq } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();
const MODEL = "claude-opus-4-8";
const SUN_ENUM = ["full_sun", "part_sun", "part_shade", "full_shade"];

const SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    daysToMaturity: { type: "string" },
    sun: { type: "string", enum: ["", "full_sun", "part_sun", "part_shade", "full_shade"] },
    hardinessZones: { type: "string" }, latinName: { type: "string" },
    seedCount: { type: "string" }, weightGrams: { type: "string" },
    shortDescription: { type: "string" }, notes: { type: "array", items: { type: "string" } },
  },
  required: ["daysToMaturity","sun","hardinessZones","latinName","seedCount","weightGrams","shortDescription","notes"],
};
const SYSTEM = `You enrich seed product records for Wayland Farms. Extract fields from the name and description.
- Prefer facts in the description. If absent, supply standard, reliable horticultural facts for the species/variety; if genuinely uncertain leave "". Never fabricate precise numbers not stated and not standard.
- daysToMaturity integer-as-string else "". sun one of ""|full_sun|part_sun|part_shade|full_shade. hardinessZones like "3-9" or "". latinName binomial or "". seedCount/weightGrams only if stated else "". shortDescription one sentence <=160 chars, premium voice. notes: short strings. Never use em-dashes.`;

async function enrich(name: string, description: string) {
  const r = await client.messages.create({
    model: MODEL, max_tokens: 900, thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Name: ${name}\nDescription (may be HTML):\n${(description||"").slice(0,4000)}` }],
  });
  const b = r.content.find((x) => x.type === "text");
  if (!b || b.type !== "text") throw new Error("no output");
  return JSON.parse(b.text);
}

async function main() {
  const prods = await db.query.products.findMany({
    where: eq(schema.products.enabled, true),
    columns: { id: true, name: true, description: true, daysToMaturity: true, sun: true, hardinessZones: true, latinName: true, shortDescription: true },
    with: { variants: { columns: { id: true, seedCount: true }, limit: 1 } },
  });
  console.log(`${prods.length} products to process`);
  let done = 0, filled = 0, failed = 0;
  const CONC = 6;
  for (let i = 0; i < prods.length; i += CONC) {
    await Promise.all(prods.slice(i, i + CONC).map(async (p) => {
      try {
        const e = await enrich(p.name, p.description ?? "");
        const upd: Record<string, unknown> = {};
        if (p.daysToMaturity == null && e.daysToMaturity?.trim()) { const n = parseInt(e.daysToMaturity, 10); if (!isNaN(n)) upd.daysToMaturity = n; }
        if (p.sun == null && SUN_ENUM.includes(e.sun)) upd.sun = e.sun;
        if (!p.hardinessZones && e.hardinessZones?.trim()) upd.hardinessZones = e.hardinessZones.trim();
        if (!p.latinName && e.latinName?.trim()) upd.latinName = e.latinName.trim();
        if (!p.shortDescription && e.shortDescription?.trim()) upd.shortDescription = e.shortDescription.trim();
        if (Object.keys(upd).length) { upd.updatedAt = new Date(); await db.update(schema.products).set(upd).where(eq(schema.products.id, p.id)); filled++; }
        const v = p.variants[0];
        if (v && v.seedCount == null && e.seedCount?.trim()) { const n = parseInt(e.seedCount, 10); if (!isNaN(n)) await db.update(schema.variants).set({ seedCount: n }).where(eq(schema.variants.id, v.id)); }
      } catch { failed++; }
      done++;
    }));
    if (i % 60 === 0 || i + CONC >= prods.length) console.log(`  ${done}/${prods.length} done, ${filled} updated, ${failed} failed`);
  }
  console.log(`DONE: ${done} processed, ${filled} updated, ${failed} failed`);
}
main().then(() => process.exit(0)).catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
