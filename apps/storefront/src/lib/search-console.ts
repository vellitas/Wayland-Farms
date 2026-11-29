import "server-only";
import { GoogleAuth } from "google-auth-library";

/**
 * Google Search Console ranking layer. Reads a service-account key and the
 * verified site URL from env, queries Search Analytics, and turns the rows into
 * actionable opportunities (near-page-one queries, high-impression low-click
 * pages). Feeds the SEO page and, later, the weekly briefing.
 */

const SITE = process.env.GSC_SITE_URL || "";
const RAW = process.env.GSC_SERVICE_ACCOUNT_JSON || "";

export function gscConfigured(): boolean {
  return Boolean(SITE && RAW);
}

let clientPromise: Promise<import("google-auth-library").AuthClient> | null = null;
function getClient() {
  if (!clientPromise) {
    const auth = new GoogleAuth({
      credentials: JSON.parse(RAW),
      scopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
    });
    clientPromise = auth.getClient();
  }
  return clientPromise;
}

type GscRow = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };

async function query(body: Record<string, unknown>): Promise<GscRow[]> {
  const client = await getClient();
  const res = await client.request<{ rows?: GscRow[] }>({
    url: `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(SITE)}/searchAnalytics/query`,
    method: "POST",
    data: body,
  });
  return res.data.rows ?? [];
}

export type SearchOpportunity = {
  query: string;
  page: string;
  productSlug: string | null;
  ecwidProductId: number | null; // legacy Ecwid URLs (-p<id>) still appear in Search Console
  impressions: number;
  clicks: number;
  ctr: number;
  position: number;
  kind: "striking" | "low_ctr" | "other";
};

export type SearchInsights = {
  configured: boolean;
  error?: string;
  startDate: string;
  endDate: string;
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  topQueries: { query: string; clicks: number; impressions: number; position: number }[];
  opportunities: SearchOpportunity[];
};

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function getSearchInsights(days = 28): Promise<SearchInsights> {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - days);
  const startDate = iso(start);
  const endDate = iso(end);
  const base: SearchInsights = {
    configured: gscConfigured(),
    startDate,
    endDate,
    totals: { clicks: 0, impressions: 0, ctr: 0, position: 0 },
    topQueries: [],
    opportunities: [],
  };
  if (!gscConfigured()) return { ...base, error: "Search Console is not connected." };

  try {
    const [agg, byQuery, byQP] = await Promise.all([
      query({ startDate, endDate, dimensions: [], dataState: "all" }),
      query({ startDate, endDate, dimensions: ["query"], rowLimit: 10, dataState: "all" }),
      query({ startDate, endDate, dimensions: ["query", "page"], rowLimit: 250, dataState: "all" }),
    ]);

    const t = agg[0];
    const totals = t
      ? { clicks: t.clicks, impressions: t.impressions, ctr: t.ctr, position: t.position }
      : base.totals;

    const topQueries = byQuery.map((r) => ({
      query: r.keys?.[0] ?? "",
      clicks: r.clicks,
      impressions: r.impressions,
      position: r.position,
    }));

    const opportunities: SearchOpportunity[] = byQP
      .map((r): SearchOpportunity => {
        const page = r.keys?.[1] ?? "";
        const slug = page.match(/\/product\/([a-z0-9-]+)/)?.[1] ?? null;
        const ecwid = page.match(/-p(\d+)(?:[/?#]|$)/)?.[1];
        let kind: SearchOpportunity["kind"] = "other";
        if (r.position > 5 && r.position <= 20) kind = "striking";
        else if (r.position <= 10 && r.impressions >= 10 && r.ctr < 0.02) kind = "low_ctr";
        return {
          query: r.keys?.[0] ?? "",
          page,
          productSlug: slug,
          ecwidProductId: ecwid ? Number(ecwid) : null,
          impressions: r.impressions,
          clicks: r.clicks,
          ctr: r.ctr,
          position: r.position,
          kind,
        };
      })
      .filter((o) => o.impressions >= 1)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 25);

    return { configured: true, startDate, endDate, totals, topQueries, opportunities };
  } catch (e) {
    const err = e as { response?: { data?: { error?: { message?: string } } }; message?: string };
    return { ...base, error: err.response?.data?.error?.message ?? err.message ?? "Search Console query failed." };
  }
}
