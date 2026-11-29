import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { db, sql } from "@wayland/db";

/**
 * Competitor-watcher. Claude researches current best-sellers and trends via the
 * web_search tool, grounded in our catalog, and returns a decision-ready HTML
 * digest (trending varieties, gaps to source, pricing signals, seasonal moves,
 * look/voice ideas). Run on a schedule; stored for the Trends admin page.
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";

async function catalogContext(): Promise<string> {
  const cats = (await db.execute(sql`
    select c.name, count(pc.product_id)::int n
    from categories c
    join product_categories pc on pc.category_id = c.id
    join products p on p.id = pc.product_id and p.enabled = true
    group by c.name order by n desc limit 15`)) as unknown as { name: string; n: number }[];
  const lines = cats.map((r) => `${r.name} (${r.n})`).join(", ");
  return `Wayland Farms sells rare, heirloom, and organic seeds. Brand name Wayland Chiles; a premium chile and pepper specialist with a strong heirloom tomato line. Positioning: premium and authoritative, not lowest price. Strongest categories by enabled product count: ${lines}.`;
}

function textOf(r: Anthropic.Message): string {
  return r.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

export async function runCompetitorScan(): Promise<string> {
  const ctx = await catalogContext();

  // Step 1: research with web search. Text blocks here include the model's
  // between-search narration plus the gathered facts and source URLs.
  const researchPrompt = `You are a market analyst for Wayland Farms. ${ctx}

Research CURRENT best-selling and trending seeds in our categories (hot peppers and chiles, heirloom tomatoes, and our other vegetable, herb, and flower lines). Draw on Amazon best-sellers, the best-seller or popular collections of major seed companies (Johnny's, Baker Creek, Botanical Interests, High Mowing), All-America Selections winners, and recent gardening press. Do up to 8 searches, then write detailed notes: specific varieties, any prices you saw, and the source URLs.`;

  let msgs: Anthropic.MessageParam[] = [{ role: "user", content: researchPrompt }];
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
  const findings = textOf(r);

  // Step 2: write the clean HTML digest, no tools, fresh token budget.
  const writePrompt = `Using the research notes below, write a decision-ready market digest for Wayland Farms as clean semantic HTML. Use <h3> for section headings, <p>, <ul><li>, and <a href="..."> for sources. Sections, in order:
<h3>Trending now</h3> top trending varieties this season and why.
<h3>Gaps to consider</h3> in-demand varieties we most likely do NOT carry and should source, as specific as possible.
<h3>Pricing and positioning signals</h3> what competitors charge and how they position.
<h3>Seasonal moves</h3> what to feature or merchandise next given the time of year.
<h3>Look and voice ideas</h3> adapt-not-copy ideas from leading sites.

Be fact-based and specific, cite source links from the notes, keep it tight. NEVER use em-dashes (the "—" character); use commas or colons. Output ONLY the HTML, no preamble.

RESEARCH NOTES:
${findings.slice(0, 14000)}`;

  const w = await client.messages.create({
    model: MODEL,
    max_tokens: 4000,
    messages: [{ role: "user", content: writePrompt }],
  });

  return textOf(w).replace(/\s*—\s*/g, ", ");
}

export async function getLatestReport(): Promise<{ html: string; createdAt: Date } | null> {
  const r = await db.query.competitorReports.findFirst({
    orderBy: (t, { desc }) => desc(t.createdAt),
  });
  return r ? { html: r.html, createdAt: r.createdAt } : null;
}
