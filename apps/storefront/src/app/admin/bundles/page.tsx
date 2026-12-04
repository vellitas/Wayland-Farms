import { getAdminBundles, getBundleCatalog } from "@/lib/bundles";
import { BundleBuilder } from "./bundle-builder";

export const dynamic = "force-dynamic";

export default async function BundlesPage() {
  const [bundles, catalog] = await Promise.all([getAdminBundles(), getBundleCatalog()]);
  const live = bundles.filter((b) => b.enabled).length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Bundles</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Themed collections: a hard-to-find or thin-margin hero plus cheap, high-margin complements,
          priced to an 80% blended margin. Build one below (live cost + margin as you add items), then
          <strong> prepackage</strong> it: &quot;Pack&quot; pulls the component seed from stock and adds packed
          bundle units. A bundle sale draws down those packed units. {live} of {bundles.length} live.
        </p>
      </div>
      <BundleBuilder catalog={catalog} bundles={bundles} />
    </div>
  );
}
