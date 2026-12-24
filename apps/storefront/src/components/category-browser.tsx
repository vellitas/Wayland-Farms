"use client";

import { useSearchParams } from "next/navigation";
import type { MaturityBucket, Product, ProductQuery } from "@/lib/types";
import { filterAndSortProducts } from "@/lib/product-filter";
import { ProductCard } from "@/components/product-card";
import { ShopFilters, SortSelect } from "@/components/shop-controls";

type Facets = {
  organicCount: number;
  maturity: { key: MaturityBucket; label: string; count: number }[];
  heat: { key: string; label: string; count: number }[];
};

function parseQuery(sp: URLSearchParams): ProductQuery {
  const maturity = sp.getAll("maturity") as MaturityBucket[];
  const heat = sp.getAll("heat") as NonNullable<ProductQuery["heat"]>;
  return {
    maturity: maturity.length ? maturity : undefined,
    heat: heat.length ? heat : undefined,
    organic: sp.get("organic") === "1",
    sort: (sp.get("sort") as ProductQuery["sort"]) ?? "featured",
  };
}

/**
 * Renders a category's products and applies filter/sort entirely in the browser from
 * the URL. The server ships the full (ISR-cached) product list once, so changing a
 * filter re-filters client-side with no server round trip or database hit.
 */
export function CategoryBrowser({
  categoryName,
  products,
  facets,
}: {
  categoryName: string;
  products: Product[];
  facets: Facets;
}) {
  const sp = useSearchParams();
  const filtered = filterAndSortProducts(products, parseQuery(sp));

  return (
    <>
      <header className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-sand pb-6">
        <div>
          <p className="eyebrow">The catalog</p>
          <h1 className="mt-2 font-display text-5xl font-semibold">{categoryName}</h1>
          <p className="mt-2 text-sm text-stone">{filtered.length} varieties</p>
        </div>
        <SortSelect />
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[220px_1fr]">
        <ShopFilters maturity={facets.maturity} organicCount={facets.organicCount} heat={facets.heat} />

        <section>
          {filtered.length === 0 ? (
            <p className="rounded-card border border-sand bg-white p-10 text-center text-stone">
              No varieties match these filters.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              {filtered.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
