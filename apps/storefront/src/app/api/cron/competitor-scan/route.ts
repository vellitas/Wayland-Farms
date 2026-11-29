import { db, schema } from "@wayland/db";
import { runCompetitorScan } from "@/lib/competitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // web research takes a while

/**
 * Competitor-watcher cron (see vercel.json). Claude researches current market
 * trends via web search and stores an HTML digest for the Trends admin page.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("unauthorized", { status: 401 });
  }
  const html = await runCompetitorScan();
  if (!html || html.length < 50) return new Response("scan produced no content", { status: 200 });
  await db.insert(schema.competitorReports).values({ html });
  return new Response(`competitor digest stored (${html.length} chars)`);
}
