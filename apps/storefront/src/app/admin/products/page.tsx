import { getAdminProducts } from "@/lib/admin";
import { formatPrice } from "@/lib/format";
import { ProductFilters } from "./filters";
import { ProductsTable } from "./products-table";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;

export default async function AdminProductsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const all = await getAdminProducts();

  const sources = [...new Set(all.map((p) => p.source))].sort();
  const categories = [...new Set(all.map((p) => p.category).filter((c): c is string => !!c))].sort();

  const q = (sp.q ?? "").toLowerCase().trim();
  const source = sp.source ?? "";
  const category = sp.category ?? "";
  const status = sp.status ?? "all";
  const sort = sp.sort ?? "revenue";

  let rows = all.filter((p) => {
    if (
      q &&
      !(
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.latinName?.toLowerCase().includes(q) ?? false)
      )
    )
      return false;
    if (source && p.source !== source) return false;
    if (category && p.category !== category) return false;
    if (status === "enabled" && !p.enabled) return false;
    if (status === "disabled" && p.enabled) return false;
    if (status === "unsold" && p.units > 0) return false;
    if (status === "bestsellers" && p.units === 0) return false;
    return true;
  });

  rows = rows.sort((a, b) => {
    switch (sort) {
      case "units": return b.units - a.units;
      case "name": return a.name.localeCompare(b.name);
      case "price": return b.priceCents - a.priceCents;
      default: return b.revenueCents - a.revenueCents;
    }
  });

  const shown = rows.slice(0, 500);

  const stats = {
    total: all.length,
    enabled: all.filter((p) => p.enabled).length,
    unsold: all.filter((p) => p.units === 0).length,
    revenue: all.reduce((s, p) => s + p.revenueCents, 0),
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-forest">Products</h1>
          <p className="mt-1 text-sm text-stone">
            {stats.total} listings · {stats.enabled} enabled · {stats.unsold} never sold ·{" "}
            {formatPrice(stats.revenue)} lifetime
          </p>
        </div>
        <a
          href="/admin/products/new"
          className="rounded-full bg-moss px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-moss-600"
        >
          + Add product
        </a>
      </div>

      <div className="mt-6">
        <ProductFilters sources={sources} categories={categories} resultCount={rows.length} />
      </div>

      <div className="mt-4">
        <ProductsTable products={shown} />
        {rows.length > shown.length && (
          <p className="mt-3 text-sm text-stone">
            Showing first {shown.length} of {rows.length}, narrow the filter to see more.
          </p>
        )}
      </div>
    </div>
  );
}
