import "../migrate/env";
import { db, schema } from "../src/index";
import { eq } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Generate Journal posts as DRAFTS for review. Nothing is published: every row
 * lands with status 'draft' so the owner reviews and publishes each from
 * /admin/journal. Content spans the brand's real life: growing, seasonal timing,
 * culinary use, preservation, and sustainable gardening.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/generate-journal-drafts.ts
 *
 * Requires ANTHROPIC_API_KEY and DATABASE_URL (or DIRECT_URL) in the env.
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";

const TOPICS = [
  "Drying and storing your chile harvest: air drying, dehydrator, and oven methods, plus turning dried pods into flakes and powder for the pantry.",
  "Fermenting your own hot sauce from harvest to bottle: lacto-fermentation basics, salt brine ratios, keeping the mash safely submerged, blending, and bottling.",
  "Chile-infused oils, vinegars, and honey: how to capture pepper flavor for the kitchen, with clear food-safety guidance on each method.",
  "A winter seed-starting calendar for peppers: counting back from your last frost, why chiles need the earliest start, heat mats, and getting superhots going in deep winter.",
  "What to do with a glut of peppers: practical ways to preserve and use an overflowing harvest so nothing goes to waste, from freezing to pickling to sauces.",
  "Building living soil: the foundation of a sustainable home garden, covering compost, cover crops, mulching, and caring for the land you grow on.",
];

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
  },
  required: ["title", "slug", "dek", "category", "bodyHtml", "faqs", "readingMinutes"],
} as const;

const SYSTEM = `You write the Journal for Wayland Farms, a premium seed store selling rare, heirloom, and organic seeds, with a strong line of chile peppers. The people behind Wayland Farms grow, cook, and preserve their own produce every day, drying, fermenting, making sauces and infusions, and they garden with real care for the land. Your job is to draft one complete, genuinely useful article from the topic the user gives you.

Voice and standards:
- Premium, authoritative, warm. Write for an intelligent home gardener and cook. No hype, no filler.
- Fact-based only. Use well-established horticultural and culinary facts. NEVER invent statistics, study citations, or specific claims you are not confident are true. Speak in ranges when a precise number is not standard knowledge.
- Make no guarantees about results, yields, or germination rates.
- FOOD SAFETY IS NON-NEGOTIABLE. For any preservation or infusion content, give safe, standard guidance and name the real risks plainly. Specifically: chile-infused oil carries a botulism risk, so direct readers to use thoroughly dried chiles, refrigerate, and use within a short window, or to treat fresh-chile oil as a make-fresh-and-use-same-day item. For fermentation, stress keeping the mash fully submerged under brine, using an adequate salt ratio, and refrigerating or using the finished sauce. For canning, point readers to tested, high-acid water-bath recipes and warn against improvising low-acid canning. Recommend following tested recipes from a trusted source rather than guessing.
- NEVER use em-dashes (the "—" character). Use commas, colons, or periods instead.

Format:
- title: compelling, specific, under ~70 characters, title case.
- slug: lowercase, hyphenated, derived from the title.
- dek: one or two sentences that make someone want to read on.
- category: a short label such as "Peppers", "Seed Starting", "Preserving", "In the Kitchen", or "Sustainability".
- bodyHtml: 700 to 1100 words of clean semantic HTML using <p>, <h2>, <ul>/<li>, <strong>, and the occasional <blockquote>. No <h1>. Do not include <html>, <head>, or <body> wrappers. Open with a strong paragraph, not a heading.
- Internal links: where it reads naturally, link to "/shop" with anchor text like "browse our seeds", and you may link to "/journal" for related reading. Do not invent product or collection URLs; use only "/shop" and "/journal".
- faqs: 3 to 6 real questions a reader would search, each with a concise, accurate answer of 2 to 4 sentences. These power our FAQ schema.
- readingMinutes: estimate from the body length at about 200 words per minute, minimum 4.`;

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}
function stripEmDashes(s: string): string {
  return s.replace(/\s*—\s*/g, ", ").replace(/—/g, ", ");
}

async function uniqueSlug(base: string): Promise<string> {
  const root = slugify(base) || "post";
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? root : `${root}-${n}`;
    const existing = await db.query.journalPosts.findFirst({
      where: eq(schema.journalPosts.slug, candidate),
      columns: { id: true },
    });
    if (!existing) return candidate;
  }
  return `${root}-x`;
}

async function generateOne(topic: string): Promise<string> {
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 7000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Topic for the Journal post:\n\n${topic}` }],
  });
  const resp = await stream.finalMessage();
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("No content returned.");
  const post = JSON.parse(block.text) as {
    title: string; slug: string; dek: string; category: string;
    bodyHtml: string; faqs: { q: string; a: string }[]; readingMinutes: number;
  };
  const slug = await uniqueSlug(post.slug || post.title);
  await db.insert(schema.journalPosts).values({
    slug,
    title: stripEmDashes(post.title),
    dek: stripEmDashes(post.dek),
    category: post.category.trim() || "Growing",
    bodyHtml: stripEmDashes(post.bodyHtml),
    faqs: post.faqs.map((f) => ({ q: stripEmDashes(f.q), a: stripEmDashes(f.a) })),
    readingMinutes: Math.max(4, Math.round(post.readingMinutes) || 6),
    status: "draft",
  });
  return `${post.title}  ->  /journal/${slug} (draft)`;
}

async function main() {
  // Topics can be passed as CLI args (one per arg); otherwise use the defaults.
  const topics = process.argv.slice(2).length ? process.argv.slice(2) : TOPICS;
  console.log(`Generating ${topics.length} draft posts...`);
  // Limited concurrency to be gentle on rate limits.
  const CONC = 2;
  const results: string[] = [];
  for (let i = 0; i < topics.length; i += CONC) {
    const chunk = topics.slice(i, i + CONC);
    const res = await Promise.all(
      chunk.map((t) => generateOne(t).catch((e) => `FAILED: ${t.slice(0, 50)}... (${(e as Error).message})`)),
    );
    for (const r of res) {
      results.push(r);
      console.log(" ", r);
    }
  }
  const ok = results.filter((r) => !r.startsWith("FAILED")).length;
  console.log(`\nDone. ${ok}/${topics.length} drafts created. Review and publish at /admin/journal.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
