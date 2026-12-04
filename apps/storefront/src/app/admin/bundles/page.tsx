import Link from "next/link";
import { getAdminBundles } from "@/lib/bundles";
import { formatPrice } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function BundlesPage() {
  const bundles = await getAdminBundles();
  const live = bundles.filter((b) => b.enabled).length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Bundles</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Themed collections: a hard-to-find or thin-margin hero paired with cheap, high-margin
          complements so the blended margin clears your 65% floor. Generated as disabled drafts by{" "}
          <code className="rounded bg-sand px-1 text-xs">suggest-bundles.ts</code>. Review, tweak the price,
          and enable the ones you want. {live} of {bundles.length} live.
        </p>
      </div>

      {bundles.length === 0 ? (
        <p className="text-sm text-stone">No bundles yet. Run <code className="rounded bg-sand px-1 text-xs">suggest-bundles.ts --apply</code> to draft some.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-sand bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-sand bg-cream/40 text-left text-xs uppercase tracking-wide text-stone">
              <tr>
                <th className="px-3 py-2">Bundle</th>
                <th className="px-3 py-2">Theme</th>
                <th className="px-3 py-2 text-right">Price</th>
                <th className="px-3 py-2 text-right">Cost</th>
                <th className="px-3 py-2 text-right">Margin</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {bundles.map((b) => (
                <tr key={b.id} className="border-t border-sand/60 align-top">
                  <td className="px-3 py-2">
                    <Link href={`/admin/products/${b.id}/edit`} className="font-medium text-forest hover:text-moss">{b.name}</Link>
                    <p className="mt-0.5 text-xs text-stone">{b.components.join(" · ")}</p>
                  </td>
                  <td className="px-3 py-2 text-stone">{b.theme}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.priceCents != null ? formatPrice(b.priceCents) : ""}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-stone">{b.costCents != null ? formatPrice(b.costCents) : ""}</td>
                  <td className={`px-3 py-2 text-right tabular-nums font-medium ${b.marginPct != null && b.marginPct >= 0.65 ? "text-moss-600" : "text-clay"}`}>{b.marginPct != null ? `${Math.round(b.marginPct * 100)}%` : ""}</td>
                  <td className="px-3 py-2">
                    {b.enabled
                      ? <span className="rounded-full bg-moss/15 px-2 py-0.5 text-xs font-medium text-moss-600">live</span>
                      : <span className="rounded-full bg-sand px-2 py-0.5 text-xs font-medium text-stone">draft</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
