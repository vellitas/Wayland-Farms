import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Draft a Journal post with Claude: a genuinely useful, fact-based growing guide
 * in the Wayland Farms voice, structured for AI answer engines (FAQPage schema).
 * The admin reviews and publishes (propose + approve); nothing goes live
 * automatically.
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";

export type GeneratedPost = {
  title: string;
  slug: string;
  dek: string;
  category: string;
  bodyHtml: string;
  faqs: { q: string; a: string }[];
  readingMinutes: number;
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
      minItems: 3,
      maxItems: 6,
    },
    readingMinutes: { type: "integer" },
  },
  required: ["title", "slug", "dek", "category", "bodyHtml", "faqs", "readingMinutes"],
} as const;

const SYSTEM = `You write the Journal for Wayland Farms, a premium seed store selling rare, heirloom, and organic seeds with a strong line of chile peppers. Your job is to draft one complete, genuinely useful growing guide from the topic the user gives you.

Voice and standards:
- Premium, authoritative, warm. Write for an intelligent home gardener. No hype, no filler.
- Fact-based only. Use well-established horticultural facts. NEVER invent statistics, study citations, or specific claims you are not confident are true. If a precise number is not standard knowledge, speak in ranges or omit it.
- Make no guarantees about results, yields, or germination rates. We cannot control a customer's garden.
- NEVER use em-dashes (the "—" character). Use commas, colons, or periods instead.

Format:
- title: compelling, specific, under ~70 characters. Title case.
- slug: lowercase, hyphenated, derived from the title, no stop-word clutter.
- dek: one or two sentences, a standfirst that makes someone want to read on.
- category: a short label such as "Peppers", "Seed Starting", "Tomatoes", "Technique", or "Herbs".
- bodyHtml: 600 to 1000 words of clean semantic HTML. Use <p>, <h2>, <ul>/<li>, <strong>, and the occasional <blockquote>. No <h1> (the title renders separately). Do not include <html>, <head>, or <body> wrappers. Open with a strong paragraph, not a heading.
- Internal links: where it reads naturally, link to "/shop" with anchor text like "browse our seeds". Only use "/shop" and "/journal" as internal URLs; do not invent product or collection URLs.
- faqs: 3 to 6 real questions a grower would ask on this topic, each with a concise, accurate answer (2 to 4 sentences). These power our FAQ schema, so make them genuinely searchable questions.
- readingMinutes: estimate from the body length at about 200 words per minute, minimum 3.`;

export async function generateJournalPost(topic: string): Promise<GeneratedPost> {
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 6000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Topic for the Journal post:\n\n${topic.slice(0, 2000)}` }],
  });
  const resp = await stream.finalMessage();
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("No post content returned.");
  const post = JSON.parse(block.text) as GeneratedPost;
  // Normalize the slug and belt-and-suspenders on the em-dash rule.
  post.slug = slugify(post.slug || post.title);
  post.bodyHtml = stripEmDashes(post.bodyHtml);
  post.dek = stripEmDashes(post.dek);
  post.title = stripEmDashes(post.title);
  post.faqs = post.faqs.map((f) => ({ q: stripEmDashes(f.q), a: stripEmDashes(f.a) }));
  post.readingMinutes = Math.max(3, Math.round(post.readingMinutes) || 5);
  return post;
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function stripEmDashes(s: string): string {
  return s.replace(/\s*—\s*/g, ", ").replace(/—/g, ", ");
}
