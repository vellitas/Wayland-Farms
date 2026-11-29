import Link from "next/link";
import { getPricingSuggestions } from "@/lib/pricing";
import { formatPrice } from "@/lib/format";
import { PricingTable } from "./pricing-table";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const { suggestions, summary } = await getPricingSuggestions();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Pricing</h1>
        <p className="mt-1 text-sm text-stone">
          Data-driven price-raise proposals. Nothing changes until you apply it. Reasons draw on
          margin, sales history, and your Amazon willingness-to-pay data.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Price raises proposed" value={summary.proposals.toString()} sub={`of ${summary.reviewed} products reviewed`} />
        <Stat label="Proven sellers" value={summary.provenSellers.toString()} sub="10+ all-time sales, listed first" />
        <Stat
          label="Monthly upside"
          value={formatPrice(summary.monthlyUpsideCents)}
          sub="estimated, if applied and demand holds"
          highlight
        />
      </div>

      <p className="text-xs text-stone">
        This is a catalog-wide repricing to your evidence-based targets: proven sellers to $6.49,
        other selling packets to the $4.99 floor, with proven sellers first. Everything is selected
        by default, untick any you want to skip, edit any price, then apply. Upside is estimated
        from your roughly two years of carried sales history, so treat it as direction, not a
        promise. Load unit costs on <Link href="/admin/margins" className="text-moss hover:underline">Margins</Link> to
        sharpen margin-based proposals.
      </p>

      {suggestions.length === 0 ? (
        <div className="rounded-xl border border-moss/30 bg-parchment p-6 text-sm text-stone">
          No price changes to propose right now. Prices look healthy against margin, demand, and the
          market floor. Add unit costs on the <Link href="/admin/margins" className="text-moss hover:underline">Margins</Link> page
          to unlock margin-based proposals.
        </div>
      ) : (
        <PricingTable rows={suggestions} />
      )}
    </div>
  );
}

function Stat({ label, value, sub, highlight }: { label: string; value: string; sub: string; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border p-5 ${highlight ? "border-moss/40 bg-moss/5" : "border-sand bg-white"}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-stone">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold text-forest">{value}</p>
      <p className="mt-1 text-sm text-stone">{sub}</p>
    </div>
  );
}
