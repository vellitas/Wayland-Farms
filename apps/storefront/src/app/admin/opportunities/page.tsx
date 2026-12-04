import { getMarketOpportunities } from "@/lib/opportunities";
import { OpportunitiesTable } from "./opportunities-table";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage() {
  const { items, totalCurated, capped } = await getMarketOpportunities();
  const carried = items.filter((i) => i.carried).length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Market opportunities</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Overall Amazon market demand (360-day search clicks), kept entirely separate from your own
          sales and the restock plan. Curated to real single varieties (bundles, spices, and gear
          filtered out). Push the popular, high-margin varieties you carry to fund the niche catalog,
          and scan the add candidates for gaps. {carried} of your varieties matched the market;
          {capped ? " add-candidate listings are capped to the top per category." : ""}
        </p>
      </div>
      <OpportunitiesTable items={items} totalCurated={totalCurated} />
    </div>
  );
}
