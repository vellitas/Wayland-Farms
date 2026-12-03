import { getLabelProducts } from "@/lib/planting";
import { SITE_URL } from "@/lib/site";
import { LabelStudio } from "./label-studio";

export const dynamic = "force-dynamic";

export default async function LabelsPage() {
  const products = await getLabelProducts();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Labels</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          One DK-1209 (1.1&quot; × 2.4&quot;) label per packet. The QR goes to that variety&apos;s planting
          page, so it replaces the separate planting sticker. Switch on the Amazon barcode when you&apos;re
          printing for FBA. Print straight to the Brother driver, or download the exact PNG for brother_ql.
        </p>
      </div>
      <LabelStudio products={products} siteUrl={SITE_URL} />
    </div>
  );
}
