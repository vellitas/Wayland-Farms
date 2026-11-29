import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Pull structured facets out of a product's description (days to maturity, sun,
 * zones, latin name, packet contents), and fill gaps with reliable horticultural
 * facts where the description is silent. Fact-first: blank beats a guess. The
 * admin reviews and applies (propose + approve).
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";

export type Enrichment = {
  daysToMaturity: string;
  sun: string;
  hardinessZones: string;
  latinName: string;
  seedCount: string;
  weightGrams: string;
  shortDescription: string;
  notes: string[];
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    daysToMaturity: { type: "string" },
    sun: { type: "string", enum: ["", "full_sun", "part_sun", "part_shade", "full_shade"] },
    hardinessZones: { type: "string" },
    latinName: { type: "string" },
    seedCount: { type: "string" },
    weightGrams: { type: "string" },
    shortDescription: { type: "string" },
    notes: { type: "array", items: { type: "string" } },
  },
  required: ["daysToMaturity", "sun", "hardinessZones", "latinName", "seedCount", "weightGrams", "shortDescription", "notes"],
} as const;

const SYSTEM = `You enrich seed product records for Wayland Farms, a premium seed store. Extract these fields from the product name and description.

Rules:
- Prefer facts explicitly stated in the description.
- If a field is NOT in the description, you may supply well-established horticultural facts for that species or variety (for example, peppers are full sun; a widely-known variety's typical days to maturity). Do this only when the fact is standard and reliable. If genuinely uncertain, leave it blank ("").
- NEVER fabricate precise numbers (exact days, seed counts, weights) that are neither stated nor standard. Blank is better than a guess.
- daysToMaturity: integer as a string, else "".
- sun: one of "", "full_sun", "part_sun", "part_shade", "full_shade".
- hardinessZones: like "3-9" where meaningful; for frost-tender annuals grown everywhere, leave "".
- latinName: binomial such as "Capsicum annuum", else "".
- seedCount: approximate seeds per packet only if stated, else "".
- weightGrams: packet weight in grams only if stated, else "".
- shortDescription: one sentence, 160 characters or fewer, premium voice, fact-based.
- notes: short strings noting which values came from general knowledge versus the description, plus anything to verify.
- NEVER use em-dashes (the "—" character); use commas or colons.`;

export async function generateEnrichment(input: {
  name: string;
  description: string;
  latinName?: string | null;
}): Promise<Enrichment> {
  const user = `Name: ${input.name}
Existing latin name: ${input.latinName || "(none)"}
Description (may contain HTML):
${(input.description || "(none)").slice(0, 4000)}`;
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: 900,
    thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
  });
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("No enrichment output returned.");
  return JSON.parse(block.text) as Enrichment;
}
