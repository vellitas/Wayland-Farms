import Link from "next/link";
import { getScheduleFReport } from "@/lib/taxes";
import { formatPrice } from "@/lib/format";
import { CsvButton } from "./csv-button";

export const dynamic = "force-dynamic";

export default async function TaxesPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const now = new Date();
  const wanted = sp.year ? parseInt(sp.year) : now.getUTCFullYear();
  const report = await getScheduleFReport(Number.isFinite(wanted) ? wanted : now.getUTCFullYear());
  const years = report.years.length ? report.years : [report.year];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-forest">Schedule F totals</h1>
          <p className="mt-1 max-w-prose text-sm text-stone">
            Approved purchases for the year, grouped by Schedule F line. Drafts and cancelled orders are excluded.
            Inbound shipping and postage fold into Freight (line 18); sales tax paid is shown separately to add to item cost at filing.
          </p>
        </div>
        <CsvButton year={report.year} lines={report.lines} />
      </div>

      <div className="flex flex-wrap gap-2">
        {years.map((y) => (
          <Link key={y} href={`/admin/taxes?year=${y}`}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${y === report.year ? "bg-forest text-cream" : "border border-sand text-ink hover:border-forest"}`}>
            {y}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label={`Total purchases ${report.year}`} value={formatPrice(report.grandTotalCents)} />
        <Stat label="Shipping / freight" value={formatPrice(report.shippingCents)} />
        <Stat label="Sales tax paid" value={formatPrice(report.taxCents)} />
        <Stat label="Line items" value={String(report.lines.length)} />
      </div>

      {report.lines.length === 0 ? (
        <p className="rounded-xl border border-sand bg-white p-6 text-sm text-stone">No approved purchases recorded for {report.year} yet.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-sand bg-white p-5">
            <h2 className="font-medium text-forest">By Schedule F line</h2>
            <table className="mt-3 w-full text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-stone"><th className="pb-2">Line</th><th className="pb-2">Category</th><th className="pb-2 text-right">Total</th></tr></thead>
              <tbody>
                {report.categories.map((c) => (
                  <tr key={c.category} className="border-t border-sand/60">
                    <td className="py-1.5 pr-2 text-stone">{c.line}</td>
                    <td className="py-1.5 pr-2 text-ink">{c.label}</td>
                    <td className="py-1.5 text-right font-medium">{formatPrice(c.totalCents)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-sand">
                  <td className="py-2" /><td className="py-2 text-right font-medium text-stone">Sales tax paid</td><td className="py-2 text-right">{formatPrice(report.taxCents)}</td>
                </tr>
                <tr className="border-t border-sand font-semibold text-forest">
                  <td className="py-2" /><td className="py-2 text-right">Grand total</td><td className="py-2 text-right">{formatPrice(report.grandTotalCents)}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="rounded-xl border border-sand bg-white p-5">
            <h2 className="font-medium text-forest">By vendor</h2>
            <table className="mt-3 w-full text-sm">
              <tbody>
                {report.vendors.map((v) => (
                  <tr key={v.vendorName} className="border-t border-sand/60">
                    <td className="py-1.5 text-ink">{v.vendorName}</td>
                    <td className="py-1.5 text-right font-medium">{formatPrice(v.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {report.lines.length > 0 && (
        <section className="rounded-xl border border-sand bg-white p-5">
          <h2 className="font-medium text-forest">All purchases ({report.lines.length})</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-stone">
                <th className="pb-2 pr-3">Date</th><th className="pb-2 pr-3">Vendor</th><th className="pb-2 pr-3">Item</th><th className="pb-2 pr-3">Line</th><th className="pb-2 text-right">Amount</th>
              </tr></thead>
              <tbody>
                {report.lines.map((l, i) => (
                  <tr key={i} className="border-t border-sand/60">
                    <td className="py-1.5 pr-3 whitespace-nowrap text-stone">{new Date(l.date).toLocaleDateString()}</td>
                    <td className="py-1.5 pr-3 text-ink">{l.vendor}</td>
                    <td className="py-1.5 pr-3 text-ink">{l.description}{l.quantity > 1 ? ` ×${l.quantity}` : ""}<span className="block text-[11px] text-stone">{l.category}</span></td>
                    <td className="py-1.5 pr-3 text-stone">{l.line}</td>
                    <td className="py-1.5 text-right">{formatPrice(l.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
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
