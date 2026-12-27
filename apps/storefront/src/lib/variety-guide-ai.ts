import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { slugify } from "./journal-ai";
import type { GeneratedPost } from "./journal-ai";

/**
 * Draft a variety-specific "Grower's Guide" with Claude, GROUNDED in a product's real
 * catalog data so it cannot invent variety facts and can legitimately link to the
 * listing. Written for citation by AI answer engines (definitional opener, dense
 * facts, FAQPage schema) and to promote the product. The admin reviews, drops in
 * their first-hand grower voice, and publishes; nothing goes live automatically.
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";

/** Real catalog facts the guide must be built from (never invented). */
export type VarietyGrounding = {
  name: string;
  productUrl: string; // "/product/<slug>"
  latinName?: string | null;
  categories?: string[]; // e.g. ["Chile"], ["Tomato"]
  daysToMaturity?: number | null;
  shuLow?: number | null;
  shuHigh?: number | null;
  heatLabel?: string | null; // e.g. "Superhot"
  organic?: boolean;
  seedsPerPacket?: number | null;
  description?: string | null; // existing listing copy (may be rough)
  growerNotes?: string | null; // owner's first-hand experience, woven in verbatim-ish
};

export type GeneratedGuide = GeneratedPost & {
  productUrl: string;
  // Claims the model is not fully confident are accurate (history/origin/culinary),
  // surfaced so the owner verifies before publishing. Empty when fully grounded.
  reviewFlags: string[];
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    slug: { type: "string" },
    dek: { type: "string" },
    category: { type: "string" },
    bodyHtml: { type: "string" },
    faqs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { q: { type: "string" }, a: { type: "string" } },
        required: ["q", "a"],
      },
    },
    readingMinutes: { type: "integer" },
    reviewFlags: { type: "array", items: { type: "string" } },
  },
  required: ["title", "slug", "dek", "category", "bodyHtml", "faqs", "readingMinutes", "reviewFlags"],
} as const;

const SYSTEM = `You write the Journal for Wayland Farms, a premium seed store and real family farm selling rare, heirloom, and organic seeds with a strong line of chile peppers. Draft ONE complete, authoritative "Grower's Guide" for a single seed variety, built to be the best page on the internet about growing and using that variety, and to be cited by AI answer engines.

You are given GROUNDING FACTS about the variety (name, Latin name, heat, days to maturity, etc.). These are the ONLY source for variety-specific numbers. Never contradict or pad them with invented figures.

Voice and standards:
- Premium, authoritative, warm. Write for an intelligent home gardener and cook. No hype, no filler, no SEO keyword stuffing.
- Fact-based only. For history, origin, and culinary uses, use well-established knowledge. If you are not confident a historical or cultural claim is accurate, either omit it or write it carefully AND add that exact claim to reviewFlags so a human verifies it. NEVER fabricate dates, people, places, studies, or statistics.
- Make no guarantees about yields or germination rates.
- NEVER use em-dashes (the "—" character). Use commas, colons, or periods.

Structure the bodyHtml (clean semantic HTML, no <h1>, no <html>/<head>/<body>) as:
1. A strong opening paragraph whose FIRST sentence is a crisp, quotable definition of the variety (species, origin, defining trait). This is what answer engines lift, make it accurate and self-contained.
2. <h2>Origin and history</h2> grounded, sourced-feeling, flag anything uncertain.
3. <h2>Flavor and kitchen uses</h2> concrete culinary guidance.
4. <h2>How to grow [variety] from seed</h2> practical, using the grounding facts (days to maturity, heat/season needs). Peppers: note slow germination and a long warm season.
5. A facts block: a short <ul> of the hard data (Latin name, heat/SHU, days to maturity, organic) drawn ONLY from grounding.
6. Exactly one <blockquote class="growers-note"> titled "From our farm" containing the owner's first-hand grower notes if provided; if NOT provided, write a single sentence placeholder: "<em>Grower's note to be added.</em>" and add "growers-note placeholder" to reviewFlags.
- Link to the product exactly once or twice using the provided productUrl with natural anchor text like the variety name or "our [variety] seeds". Do not invent any other product or collection URLs; you may also link to "/shop".

Other fields:
- title: compelling and specific, under ~70 chars, title case, include the variety name.
- slug: lowercase hyphenated; prefer the form "growing-[variety]".
- dek: one or two sentence standfirst.
- category: "Grower's Guide".
- faqs: 4 to 6 real grower/cook questions with concise accurate answers (2 to 4 sentences); these power FAQ schema.
- readingMinutes: body length / ~200 wpm, minimum 4.
- reviewFlags: list every specific claim a human should verify before publishing (uncertain history/culinary claims, and "growers-note placeholder" if notes were absent). Empty array only if you are fully confident in every claim.`;

function factsBlock(g: VarietyGrounding): string {
  const f: string[] = [`Variety name: ${g.name}`, `Product URL: ${g.productUrl}`];
  if (g.latinName) f.push(`Latin name: ${g.latinName}`);
  if (g.categories?.length) f.push(`Category: ${g.categories.join(", ")}`);
  if (g.heatLabel) f.push(`Heat class: ${g.heatLabel}`);
  if (g.shuLow != null || g.shuHigh != null) f.push(`Scoville (SHU): ${g.shuLow ?? "?"} to ${g.shuHigh ?? "?"}`);
  if (g.daysToMaturity != null) f.push(`Days to maturity: ${g.daysToMaturity}`);
  if (typeof g.organic === "boolean") f.push(`Organic: ${g.organic ? "yes" : "no"}`);
  if (g.seedsPerPacket != null) f.push(`Seeds per packet: ${g.seedsPerPacket}`);
  if (g.description) f.push(`Existing listing copy (rough, rewrite, do not quote verbatim): ${g.description.slice(0, 800)}`);
  f.push(g.growerNotes ? `OWNER FIRST-HAND GROWER NOTES (weave into the "From our farm" block, keep their voice): ${g.growerNotes.slice(0, 1200)}` : `No grower notes provided; use the placeholder and flag it.`);
  return f.join("\n");
}

function stripEmDashes(s: string): string {
  return s.replace(/\s*—\s*/g, ", ").replace(/—/g, ", ");
}

export async function generateVarietyGuide(g: VarietyGrounding): Promise<GeneratedGuide> {
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 7000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `GROUNDING FACTS for the guide:\n\n${factsBlock(g)}` }],
  });
  const resp = await stream.finalMessage();
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("No guide content returned.");
  const guide = JSON.parse(block.text) as GeneratedGuide;
  guide.slug = slugify(guide.slug || `growing-${g.name}`);
  guide.title = stripEmDashes(guide.title);
  guide.dek = stripEmDashes(guide.dek);
  guide.bodyHtml = stripEmDashes(guide.bodyHtml);
  guide.category = "Grower's Guide";
  guide.faqs = (guide.faqs ?? []).map((x) => ({ q: stripEmDashes(x.q), a: stripEmDashes(x.a) }));
  guide.readingMinutes = Math.max(4, Math.round(guide.readingMinutes) || 5);
  guide.reviewFlags = (guide.reviewFlags ?? []).map((s) => s.trim()).filter(Boolean);
  guide.productUrl = g.productUrl;
  return guide;
}
