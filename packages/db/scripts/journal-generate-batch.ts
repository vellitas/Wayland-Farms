/**
 * Batch-draft Journal posts for GEO/LLM authority. Generates a prioritized set of
 * citable growing guides with Claude (same voice/schema as the app's journal-ai) and
 * inserts them as DRAFTS for the owner to review and publish (propose + approve).
 *   pnpm --filter @wayland/db exec tsx scripts/journal-generate-batch.ts
 */
import "../migrate/env";
import { db, schema, eq } from "../src/index";
import Anthropic from "@anthropic-ai/sdk";
import { config } from "dotenv";
import { join } from "path";
for (const p of ["apps/storefront/.env.local", "apps/storefront/.env"]) config({ path: join(process.env.HOME!, "wayland-farms", p), override: false });

const client = new Anthropic();
const MODEL = "claude-opus-4-8";
const SCHEMA = { type: "object", additionalProperties: false, properties: { title: { type: "string" }, slug: { type: "string" }, dek: { type: "string" }, category: { type: "string" }, bodyHtml: { type: "string" }, faqs: { type: "array", items: { type: "object", additionalProperties: false, properties: { q: { type: "string" }, a: { type: "string" } }, required: ["q", "a"] } }, readingMinutes: { type: "integer" } }, required: ["title", "slug", "dek", "category", "bodyHtml", "faqs", "readingMinutes"] } as const;
const SYSTEM = `You write the Journal for Wayland Farms, a premium seed store selling rare, heirloom, and organic seeds with a strong line of chile peppers. Draft one complete, genuinely useful growing guide from the topic the user gives you.
Voice and standards:
- Premium, authoritative, warm. Write for an intelligent home gardener. No hype, no filler.
- Fact-based only. Use well-established horticultural facts. NEVER invent statistics, study citations, or specific claims you are not confident are true. If a precise number is not standard knowledge, speak in ranges or omit it.
- Make no guarantees about results, yields, or germination rates.
- NEVER use em-dashes. Use commas, colons, or periods instead.
Format:
- title: compelling, specific, under ~70 characters, Title Case.
- slug: lowercase, hyphenated, derived from the title.
- dek: one or two sentences that make someone want to read on.
- category: a short label such as "Peppers", "Seed Starting", "Tomatoes", "Technique", or "Herbs".
- bodyHtml: 700 to 1100 words of clean semantic HTML. Use <p>, <h2>, <ul>/<li>, <strong>, the occasional <blockquote>. No <h1>. No html/head/body wrappers. Open with a strong paragraph, not a heading. Structure with clear question-style <h2> sections that an answer engine can lift.
- Internal links: where natural, link to "/shop" (anchor like "browse our seeds"). Only use "/shop" and "/journal" as internal URLs; do not invent product URLs.
- faqs: 4 to 6 real questions a grower would ask, each a concise accurate 2 to 4 sentence answer. Genuinely searchable questions.
- readingMinutes: estimate at ~200 words per minute, minimum 3.`;

const TOPICS = [
  "How to germinate superhot pepper seeds like the Carolina Reaper and ghost pepper",
  "The Scoville scale explained, from bell peppers to the Carolina Reaper",
  "Starting chile peppers from seed indoors: a week by week timeline",
  "How to save and store pepper seeds from your own harvest",
  "Overwintering pepper plants to get a head start next season",
  "Why pepper plants drop their flowers, and how to fix it",
  "Guajillo, ancho, and pasilla: the dried Mexican chiles explained",
  "How to dry hot peppers and make your own chile powder",
  "Growing hot peppers in containers and small spaces",
  "Heirloom, hybrid, and open-pollinated seed: what the labels really mean",
];

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const stripEm = (s: string) => s.replace(/\s*[—–]\s*/g, ", ");

async function gen(topic: string) {
  const stream = client.messages.stream({ model: MODEL, max_tokens: 6000, thinking: { type: "adaptive" }, output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } }, system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: `Topic for the Journal post:\n\n${topic}` }] });
  const resp = await stream.finalMessage();
  const block = resp.content.find((b) => b.type === "text"); if (!block || block.type !== "text") throw new Error("no content");
  const p = JSON.parse(block.text) as any;
  p.slug = slugify(p.slug || p.title); p.title = stripEm(p.title); p.dek = stripEm(p.dek); p.bodyHtml = stripEm(p.bodyHtml);
  p.faqs = (p.faqs || []).map((f: any) => ({ q: stripEm(f.q), a: stripEm(f.a) }));
  p.readingMinutes = Math.max(3, Math.round(p.readingMinutes) || 5);
  return p;
}

async function main() {
  let ok = 0;
  for (const topic of TOPICS) {
    try {
      const p = await gen(topic);
      let slug = p.slug, n = 1;
      while (await db.query.journalPosts.findFirst({ where: eq(schema.journalPosts.slug, slug) })) slug = `${p.slug}-${++n}`;
      await db.insert(schema.journalPosts).values({ slug, title: p.title, dek: p.dek, category: p.category, bodyHtml: p.bodyHtml, faqs: p.faqs, readingMinutes: p.readingMinutes, status: "draft" } as typeof schema.journalPosts.$inferInsert);
      ok++; console.log(`  draft: ${slug} (${p.readingMinutes}m, ${p.faqs.length} FAQs) ${p.title}`);
    } catch (e) { console.log(`  FAIL ${topic.slice(0, 44)}: ${(e as Error).message}`); }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`\n${ok}/${TOPICS.length} drafts inserted (status=draft). Review and publish at /admin/journal.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
