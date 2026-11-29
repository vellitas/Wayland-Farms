import { getSeoAudit } from "@/lib/seo";
import { SeoTable } from "./seo-table";

export const dynamic = "force-dynamic";

export default async function SeoPage() {
  const rows = await getSeoAudit(60);

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-forest">SEO</h1>
      <p className="mt-1 max-w-prose text-sm text-stone">
        Products with missing, over-long, or thin search metadata, highest-selling first. Generate an
        optimized title and meta description, review it, and apply. Changes take effect on the product
        page and in the Google feed.
      </p>

      <div className="mt-6">
        {rows.length === 0 ? (
          <p className="rounded-xl border border-sand bg-white p-8 text-center text-sm text-stone">
            Every product has solid SEO metadata. Nothing to fix.
          </p>
        ) : (
          <>
            <p className="mb-3 text-sm text-stone">{rows.length} products flagged (showing highest-selling first).</p>
            <SeoTable rows={rows} />
          </>
        )}
      </div>
    </div>
  );
}
