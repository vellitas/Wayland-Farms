/**
 * Wave 2 Journal drafts: deep-dive grower guides for top varieties, each linking to
 * its real /product/<slug> page (strong GEO long-tail + conversion). Inserts as drafts.
 *   pnpm --filter @wayland/db exec tsx scripts/journal-variety-batch.ts
 */
import "../migrate/env";
import { db, schema, eq, sql } from "../src/index";
import Anthropic from "@anthropic-ai/sdk";
import { config } from "dotenv";
import { join } from "path";
for (const p of ["apps/storefront/.env.local", "apps/storefront/.env"]) config({ path: join(process.env.HOME!, "wayland-farms", p), override: false });
const client = new Anthropic();
const MODEL = "claude-opus-4-8";
const SCHEMA = { type: "object", additionalProperties: false, properties: { title: { type: "string" }, slug: { type: "string" }, dek: { type: "string" }, category: { type: "string" }, bodyHtml: { type: "string" }, faqs: { type: "array", items: { type: "object", additionalProperties: false, properties: { q: { type: "string" }, a: { type: "string" } }, required: ["q", "a"] } }, readingMinutes: { type: "integer" } }, required: ["title", "slug", "dek", "category", "bodyHtml", "faqs", "readingMinutes"] } as const;
const SYSTEM = `You write the Journal for Wayland Farms, a premium seed store known for rare and heirloom chiles. Draft one complete grower's guide to a SINGLE pepper variety from the facts provided.
Standards: premium, authoritative, warm; for an intelligent home gardener. Fact-based only, use the provided data plus well-established horticultural knowledge; NEVER invent Scoville numbers, days to maturity, or sizes that are not given, speak in ranges if unsure. No guarantees. NEVER use em-dashes.
Format:
- title: under ~70 chars, Title Case, naming the variety (e.g., "How to Grow <Variety> From Seed").
- slug: lowercase hyphenated from the title.
- dek: one or two inviting sentences.
- category: "Peppers".
- bodyHtml: 700 to 1100 words, clean semantic HTML (<p>, <h2>, <ul>/<li>, <strong>). No <h1>, no wrappers. Use clear <h2> sections such as the variety's story, how to grow it from seed, flavor and kitchen use, harvest and storage. Open with a strong paragraph.
- Internal link: link EXACTLY ONCE to the product page at the URL given in the prompt, with natural anchor text (the variety name or "our <variety> seeds"). You may also link once to "/shop". Do not invent any other product URLs.
- faqs: 4 to 6 genuine grower questions about this variety with concise accurate answers.
- readingMinutes: ~200 wpm, minimum 3.`;

const argPatterns = process.argv.filter((a) => a.startsWith("--pattern=")).map((a) => a.slice("--pattern=".length));
const PATTERNS = argPatterns.length ? argPatterns : ["%carolina reaper%red%", "%guajillo%", "%jimmy nardello%", "%peter pepper%red%", "%aji dulce%", "%bhut jolokia%red%", "%chiltepin%", "%fatalii%"];
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const stripEm = (s: string) => s.replace(/\s*[—–]\s*/g, ", ");
const stripHtml = (s: string) => (s || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

async function gen(input: string) {
  const stream = client.messages.stream({ model: MODEL, max_tokens: 6000, thinking: { type: "adaptive" }, output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } }, system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: input }] });
  const resp = await stream.finalMessage(); const block = resp.content.find((b) => b.type === "text"); if (!block || block.type !== "text") throw new Error("no content");
  const p = JSON.parse(block.text) as any;
  p.slug = slugify(p.slug || p.title); p.title = stripEm(p.title); p.dek = stripEm(p.dek); p.bodyHtml = stripEm(p.bodyHtml);
  p.faqs = (p.faqs || []).map((f: any) => ({ q: stripEm(f.q), a: stripEm(f.a) })); p.readingMinutes = Math.max(3, Math.round(p.readingMinutes) || 5);
  return p;
}

async function main() {
  let ok = 0; const seen = new Set<string>();
  for (const pat of PATTERNS) {
    const rows = (await db.execute(sql`select name, slug, latin_name, days_to_maturity, sun, hardiness_zones, short_description from products where enabled = true and slug is not null and name ilike ${pat} order by length(name) limit 1`)) as any[];
    const p = rows[0]; if (!p || seen.has(p.slug)) { console.log(`  (no match) ${pat}`); continue; } seen.add(p.slug);
    const input = `Variety: ${p.name}\nLatin name: ${p.latin_name ?? "unknown"}\nDays to maturity: ${p.days_to_maturity ?? "unknown"}\nSun: ${p.sun === "full_sun" ? "full sun" : p.sun ?? "unknown"}\nHardiness zones: ${p.hardiness_zones ?? "unknown"}\nSummary: ${p.short_description ?? ""}\nExisting notes: ${stripHtml(p.short_description).slice(0, 400)}\nProduct page URL to link to once: /product/${p.slug}`;
    try {
      const g = await gen(input);
      let slug = g.slug, n = 1; while (await db.query.journalPosts.findFirst({ where: eq(schema.journalPosts.slug, slug) })) slug = `${g.slug}-${++n}`;
      await db.insert(schema.journalPosts).values({ slug, title: g.title, dek: g.dek, category: g.category || "Peppers", bodyHtml: g.bodyHtml, faqs: g.faqs, readingMinutes: g.readingMinutes, status: "draft" } as typeof schema.journalPosts.$inferInsert);
      ok++; console.log(`  draft: ${slug} -> /product/${p.slug} (${g.faqs.length} FAQs) ${g.title}`);
    } catch (e) { console.log(`  FAIL ${p.name}: ${(e as Error).message}`); }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`\n${ok} variety deep-dives inserted (status=draft). Review at /admin/journal.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
