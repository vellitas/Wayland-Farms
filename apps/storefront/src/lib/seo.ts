import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { db, sql } from "@wayland/db";

/**
 * On-page SEO engine. Audits product metadata (missing, over-long, or thin
 * titles/descriptions) prioritized by sales, and drafts optimized replacements
 * with Claude. Propose + approve: drafts are applied only when the admin saves.
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";

export type SeoRow = {
  id: string;
  name: string;
  slug: string;
  seoTitle: string | null;
  seoDescription: string | null;
  titleLen: number;
  descLen: number;
  units: number;
  issues: string[];
};

export async function getSeoAudit(limit = 60): Promise<SeoRow[]> {
  const rows = (await db.execute(sql`
    select p.id, p.name, p.slug, p.seo_title, p.seo_description,
      coalesce(length(p.seo_title), 0)::int title_len,
      coalesce(length(p.seo_description), 0)::int desc_len,
      coalesce(s.units, 0)::int units
    from products p
    left join (select product_id, sum(quantity) units from order_items group by product_id) s on s.product_id = p.id
    where p.enabled = true
    order by units desc nulls last, p.name`)) as unknown as {
    id: string; name: string; slug: string; seo_title: string | null; seo_description: string | null;
    title_len: number; desc_len: number; units: number;
  }[];

  const out: SeoRow[] = [];
  for (const r of rows) {
    const issues: string[] = [];
    if (!r.seo_title) issues.push("No SEO title");
    else if (r.title_len > 60) issues.push(`Title too long (${r.title_len})`);
    if (!r.seo_description) issues.push("No meta description");
    else if (r.desc_len > 160) issues.push(`Description too long (${r.desc_len})`);
    else if (r.desc_len < 70) issues.push(`Description thin (${r.desc_len})`);
    if (issues.length === 0) continue;
    out.push({
      id: r.id, name: r.name, slug: r.slug, seoTitle: r.seo_title, seoDescription: r.seo_description,
      titleLen: r.title_len, descLen: r.desc_len, units: r.units, issues,
    });
  }
  return out.slice(0, limit);
}

/** Count of products that have sold and still have an SEO issue (for the action queue). */
export async function countSeoIssuesWithSales(): Promise<number> {
  const r = (await db.execute(sql`
    select count(distinct p.id)::int n
    from products p join order_items oi on oi.product_id = p.id
    where p.enabled = true and (
      p.seo_title is null or p.seo_title = '' or length(p.seo_title) > 60
      or p.seo_description is null or p.seo_description = '' or length(p.seo_description) > 160
    )`)) as unknown as { n: number }[];
  return Number(r[0]?.n ?? 0);
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: { seoTitle: { type: "string" }, seoDescription: { type: "string" } },
  required: ["seoTitle", "seoDescription"],
} as const;

const SYSTEM = `You write SEO metadata for Wayland Farms, a premium heirloom and rare seed store.
Rules:
- seoTitle: 60 characters or fewer, includes the variety/product name, compelling but not clickbait.
- seoDescription: 140 to 155 characters, benefit-led, fact-based, includes the product name naturally.
- Premium, authoritative voice. NEVER use em-dashes (the "—" character); use commas or colons instead.
- Use only facts implied by the supplied name and description. Do not invent heat levels, days, or origins.`;

export async function generateSeoFor(input: {
  name: string;
  description: string;
  category?: string;
}): Promise<{ seoTitle: string; seoDescription: string }> {
  const user = `Product: ${input.name}
Category: ${input.category ?? "seed"}
Description (may contain HTML): ${(input.description || "(none)").slice(0, 1500)}

Write the SEO title and meta description.`;
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: 600,
    thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
  });
  const block = resp.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("No SEO output returned.");
  return JSON.parse(block.text) as { seoTitle: string; seoDescription: string };
}
