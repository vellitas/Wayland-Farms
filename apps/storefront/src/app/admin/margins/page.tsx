import Link from "next/link";
import { getMargins } from "@/lib/admin";
import { formatPrice } from "@/lib/format";
import { PACKAGING_CENTS, STRIPE_PCT, STRIPE_FIXED_CENTS } from "@/lib/economics";

export const dynamic = "force-dynamic";

export default async function MarginsPage() {
  const { rows, summary } = await getMargins();
  const shown = rows.slice(0, 250);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Margins</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Margin is price minus unit cost, packaging ({formatPrice(PACKAGING_CENTS)}), and payment fees
          ({(STRIPE_PCT * 100).toFixed(1)}% plus {formatPrice(STRIPE_FIXED_CENTS)}). Shipping is excluded because
          the customer pays it. Set a unit cost on the product to light up its margin.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Products that sell" value={String(summary.sellers)} />
        <Stat label="Costed" value={`${summary.costed} / ${summary.sellers}`} />
        <Stat label="Below cost" value={String(summary.belowCost)} tone={summary.belowCost > 0 ? "bad" : undefined} />
        <Stat label="Avg margin (sellers)" value={summary.costed ? `${Math.round(summary.avgMarginPct * 100)}%` : "—"} />
      </div>

      {/* Total demand across all three channels */}
      <div className="grid grid-cols-3 gap-4">
        <Stat label="Website units" value={summary.siteUnits.toLocaleString()} />
        <Stat label="Amazon units (FBA + FBM)" value={summary.amazonUnits.toLocaleString()} />
        <Stat label="Total units sold" value={summary.totalUnits.toLocaleString()} />
      </div>

      <div className="overflow-hidden rounded-xl border border-sand bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
              <th className="px-4 py-2.5">Product</th>
              <th className="px-2 py-2.5 text-right">Price</th>
              <th className="px-2 py-2.5 text-right">Cost</th>
              <th className="px-2 py-2.5 text-right">Margin</th>
              <th className="px-2 py-2.5 text-right">%</th>
              <th className="px-2 py-2.5 text-right">Web</th>
              <th className="px-2 py-2.5 text-right">Amazon</th>
              <th className="px-4 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-b border-sand/60 last:border-0 hover:bg-cream/50">
                <td className="px-4 py-2">
                  <Link href={`/admin/products/${r.id}/edit`} className="font-medium text-forest hover:text-moss">
                    {r.name}
                  </Link>
                </td>
                <td className="px-2 py-2 text-right">{formatPrice(r.priceCents)}</td>
                <td className="px-2 py-2 text-right">
                  {r.known ? (
                    formatPrice(r.costCents ?? 0)
                  ) : (
                    <Link href={`/admin/products/${r.id}/edit`} className="text-moss hover:underline">Set cost</Link>
                  )}
                </td>
                <td className={`px-2 py-2 text-right ${r.known && r.marginCents < 0 ? "text-clay" : ""}`}>
                  {r.known ? formatPrice(r.marginCents) : "—"}
                </td>
                <td className={`px-2 py-2 text-right ${r.known && r.marginCents < 0 ? "text-clay" : "text-stone"}`}>
                  {r.known ? `${Math.round(r.marginPct * 100)}%` : "—"}
                </td>
                <td className="px-2 py-2 text-right text-stone">{r.siteUnits || "—"}</td>
                <td className="px-2 py-2 text-right text-stone">{r.amazonUnits || "—"}</td>
                <td className="px-4 py-2 text-right font-medium text-ink">{r.units || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length && (
        <p className="text-sm text-stone">Showing first {shown.length} of {rows.length}.</p>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className="rounded-xl border border-sand bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-stone">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone === "bad" ? "text-clay" : "text-forest"}`}>{value}</p>
    </div>
  );
}
