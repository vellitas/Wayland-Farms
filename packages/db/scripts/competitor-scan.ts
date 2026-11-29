import "../migrate/env";
import { db, schema } from "../src/index";
import { sql } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Competitor-watcher, run as a standalone job (GitHub Actions monthly) because a
 * thorough web-research scan exceeds a serverless function's time limit. Claude
 * researches current market trends via web search, then writes an HTML digest,
 * which is stored in competitor_reports for the Trends admin page.
 *
 *   pnpm --filter @wayland/db exec tsx scripts/competitor-scan.ts
 *
 * Requires ANTHROPIC_API_KEY and DATABASE_URL (or DIRECT_URL) in the env.
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";
const text = (r: Anthropic.Message) =>
  r.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim();

async function main() {
  const cats = (await db.execute(sql`
    select c.name, count(pc.product_id)::int n
    from categories c join product_categories pc on pc.category_id = c.id
    join products p on p.id = pc.product_id and p.enabled = true
    group by c.name order by n desc limit 15`)) as unknown as { name: string; n: number }[];
  const ctx = `Wayland Farms sells rare, heirloom, and organic seeds. Brand Wayland Chiles; a premium chile and pepper specialist with a strong heirloom tomato line. Positioning: premium, not lowest price. Strongest categories: ${cats
    .map((r) => `${r.name} (${r.n})`)
    .join(", ")}.`;

  let msgs: Anthropic.MessageParam[] = [
    {
      role: "user",
      content: `You are a market analyst for Wayland Farms. ${ctx}
Research CURRENT best-selling and trending seeds in our categories (hot peppers and chiles, heirloom tomatoes, and other vegetable, herb, and flower lines). Use Amazon best-sellers, major seed companies' best-seller collections (Johnny's, Baker Creek, Botanical Interests, High Mowing), All-America Selections winners, and recent gardening press. Do up to 8 searches, then write detailed notes: specific varieties, any prices seen, and source URLs.`,
    },
  ];
  let r: Anthropic.Message;
  let guard = 0;
  do {
    r = await client.messages.create({
      model: MODEL,
      max_tokens: 6000,
      tools: [{ type: "web_search_20260209", name: "web_search" }],
      messages: msgs,
    });
    if (r.stop_reason === "pause_turn") {
      msgs.push({ role: "assistant", content: r.content });
      guard++;
    }
  } while (r.stop_reason === "pause_turn" && guard < 8);
  const findings = text(r);

  const w = await client.messages.create({
    model: MODEL,
    max_tokens: 4000,
    messages: [
      {
        role: "user",
        content: `Using the research notes below, write a decision-ready market digest for Wayland Farms as clean semantic HTML. Use <h3> headings, <p>, <ul><li>, and <a href="..."> for sources. Sections, in order: Trending now; Gaps to consider (in-demand varieties we likely do NOT carry, be specific); Pricing and positioning signals; Seasonal moves; Look and voice ideas. Fact-based, specific, cite source links, tight. NEVER use em-dashes (the "—" character); use commas or colons. Output ONLY the HTML, no preamble.

RESEARCH NOTES:
${findings.slice(0, 14000)}`,
      },
    ],
  });
  const html = text(w).replace(/\s*—\s*/g, ", ");
  if (html.length < 200) throw new Error(`digest too short (${html.length} chars)`);
  await db.insert(schema.competitorReports).values({ html });
  console.log(`Stored competitor digest (${html.length} chars).`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("FAILED:", e.message);
    process.exit(1);
  });
