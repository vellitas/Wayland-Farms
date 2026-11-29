import Link from "next/link";
import { getAdvertising } from "@/lib/admin";
import { formatPrice } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdvertisingPage() {
  const { candidates, summary } = await getAdvertising();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Advertising</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Advertise products where you have margin, proven demand, and stock. A product&rsquo;s margin is the
          most you can pay to win a sale and break even (max CPA); breakeven ROAS is price divided by margin.
          Costs drive this, so it fills in as you complete the Margins sheet.
        </p>
      </div>

      {summary.costed === 0 ? (
        <div className="rounded-xl border border-ochre/40 bg-ochre/10 p-6 text-sm text-ink">
          No unit costs yet, so margins (and ad candidates) cannot be computed. Add costs on the{" "}
          <Link href="/admin/margins" className="font-medium text-moss hover:underline">Margins page</Link>, then
          this fills with the products worth advertising.
        </div>
      ) : candidates.length === 0 ? (
        <p className="rounded-xl border border-sand bg-white p-6 text-sm text-stone">
          No strong candidates yet. Candidates need a healthy margin (25%+), proven sales, and stock. Add more
          costs or wait for more sales data.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Stat label="Ad candidates" value={String(summary.candidates)} />
            <Stat label="Suggested test budget" value={`${formatPrice(summary.suggestedTestBudgetCents)}/mo`} />
            <Stat label="Products costed" value={String(summary.costed)} />
          </div>

          <div className="rounded-xl border border-moss/30 bg-parchment p-5 text-sm text-ink">
            <p className="font-medium text-forest">Playbook</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-stone">
              <li>Start with <strong>Google Shopping / Performance Max</strong>. Your product feed is already live in Merchant Center.</li>
              <li>Keep your target <strong>ROAS above each product&rsquo;s breakeven</strong>, and ideally 1.5x it, so the sale still profits after the ad cost.</li>
              <li>Begin with the small test budget above on the top candidates only, measure for two to three weeks, then scale winners and cut the rest.</li>
            </ul>
          </div>

          <div className="overflow-hidden rounded-xl border border-sand bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-sand text-left text-xs uppercase tracking-wide text-stone">
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-2 py-2.5 text-right">Price</th>
                  <th className="px-2 py-2.5 text-right">Margin</th>
                  <th className="px-2 py-2.5 text-right">Max CPA</th>
                  <th className="px-2 py-2.5 text-right">Breakeven ROAS</th>
                  <th className="px-4 py-2.5 text-right">Units</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.id} className="border-b border-sand/60 last:border-0 hover:bg-cream/50">
                    <td className="px-4 py-2">
                      <Link href={`/admin/products/${c.id}/edit`} className="font-medium text-forest hover:text-moss">
                        {c.name}
                      </Link>
                    </td>
                    <td className="px-2 py-2 text-right">{formatPrice(c.priceCents)}</td>
                    <td className="px-2 py-2 text-right">{formatPrice(c.marginCents)} ({Math.round(c.marginPct * 100)}%)</td>
                    <td className="px-2 py-2 text-right font-medium text-ink">{formatPrice(c.maxCpaCents)}</td>
                    <td className="px-2 py-2 text-right">{c.breakevenRoas.toFixed(1)}x</td>
                    <td className="px-4 py-2 text-right text-stone">{c.units}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-sand bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-stone">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-forest">{value}</p>
    </div>
  );
}
