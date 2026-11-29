import Link from "next/link";
import { db, inArray, schema } from "@wayland/db";
import { getSeoAudit } from "@/lib/seo";
import { getSearchInsights } from "@/lib/search-console";
import { SeoTable } from "./seo-table";

export const dynamic = "force-dynamic";

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export default async function SeoPage() {
  const [rows, gsc] = await Promise.all([getSeoAudit(60), getSearchInsights(28)]);

  // Resolve opportunities to product ids (by new slug, or by legacy Ecwid id).
  const slugs = [...new Set(gsc.opportunities.map((o) => o.productSlug).filter((s): s is string => !!s))];
  const ecwidIds = [...new Set(gsc.opportunities.map((o) => o.ecwidProductId).filter((n): n is number => !!n))];
  const idBySlug = new Map<string, string>();
  const idByEcwid = new Map<number, string>();
  if (slugs.length) {
    const prods = await db.query.products.findMany({
      where: inArray(schema.products.slug, slugs),
      columns: { id: true, slug: true },
    });
    for (const p of prods) idBySlug.set(p.slug, p.id);
  }
  if (ecwidIds.length) {
    const prods = await db.query.products.findMany({
      where: inArray(schema.products.ecwidId, ecwidIds),
      columns: { id: true, ecwidId: true },
    });
    for (const p of prods) if (p.ecwidId != null) idByEcwid.set(p.ecwidId, p.id);
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">SEO</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Search Console opportunities plus an on-page metadata audit. Generate optimized titles and
          descriptions, review, and apply. Changes take effect on the product page and the Google feed.
        </p>
      </div>

      {/* Search Console */}
      <section className="rounded-xl border border-sand bg-white p-5">
        <h2 className="font-medium text-forest">Search performance</h2>
        {!gsc.configured ? (
          <p className="mt-2 text-sm text-stone">Search Console is not connected.</p>
        ) : gsc.error ? (
          <p className="mt-2 text-sm text-clay">Search Console: {gsc.error}</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-stone">{gsc.startDate} to {gsc.endDate}</p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Clicks" value={gsc.totals.clicks.toLocaleString()} />
              <Stat label="Impressions" value={gsc.totals.impressions.toLocaleString()} />
              <Stat label="CTR" value={pct(gsc.totals.ctr)} />
              <Stat label="Avg position" value={gsc.totals.position.toFixed(1)} />
            </div>

            {gsc.opportunities.length > 0 ? (
              <div className="mt-5">
                <h3 className="text-sm font-medium text-forest">Opportunities</h3>
                <ul className="mt-2 divide-y divide-sand">
                  {gsc.opportunities.map((o, i) => {
                    const id =
                      (o.productSlug ? idBySlug.get(o.productSlug) : undefined) ??
                      (o.ecwidProductId ? idByEcwid.get(o.ecwidProductId) : undefined);
                    const href = id ? `/admin/products/${id}/edit` : o.page;
                    return (
                      <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                        <div className="min-w-0">
                          <Link href={href} className="font-medium text-forest hover:text-moss">
                            {o.query}
                          </Link>
                          {o.kind === "striking" && (
                            <span className="ml-2 rounded-full bg-ochre/15 px-2 py-0.5 text-xs text-ink">Near page 1</span>
                          )}
                          {o.kind === "low_ctr" && (
                            <span className="ml-2 rounded-full bg-clay/10 px-2 py-0.5 text-xs text-clay">Low click-through</span>
                          )}
                          <span className="block truncate text-xs text-stone">{o.page.replace("https://waylandfarms.com", "")}</span>
                        </div>
                        <div className="shrink-0 text-right text-xs text-stone">
                          pos <span className="font-medium text-ink">{o.position.toFixed(1)}</span> · {o.impressions} impr · {pct(o.ctr)} CTR
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-3 text-xs text-stone">
                  &ldquo;Near page 1&rdquo; means you rank 5 to 20: a better title/description and a little content can lift it.
                  History is still building, so this grows richer over time.
                </p>
              </div>
            ) : (
              <p className="mt-4 text-sm text-stone">Not enough search history yet. Check back as data accumulates.</p>
            )}
          </>
        )}
      </section>

      {/* On-page audit */}
      <section>
        <h2 className="font-medium text-forest">On-page metadata</h2>
        <div className="mt-3">
          {rows.length === 0 ? (
            <p className="rounded-xl border border-sand bg-white p-8 text-center text-sm text-stone">
              Every product has solid SEO metadata. Nothing to fix.
            </p>
          ) : (
            <>
              <p className="mb-3 text-sm text-stone">{rows.length} products flagged (highest-selling first).</p>
              <SeoTable rows={rows} />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-sand bg-parchment p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-stone">{label}</p>
      <p className="mt-0.5 text-lg font-semibold text-forest">{value}</p>
    </div>
  );
}
