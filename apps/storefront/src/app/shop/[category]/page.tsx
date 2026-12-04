import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getCategoryBySlug,
  getCategoryFacets,
  getProductsInCategory,
} from "@/lib/catalog";
import type { MaturityBucket, ProductQuery } from "@/lib/types";
import { ProductCard } from "@/components/product-card";
import { ShopFilters, SortSelect } from "@/components/shop-controls";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category } = await params;
  const cat = await getCategoryBySlug(category);
  if (!cat) return { title: "Shop" };
  return {
    title: `${cat.name} Seeds`,
    description: `Shop ${cat.productCount}+ ${cat.name.toLowerCase()} seed varieties, rare, heirloom, and organic selections from Wayland Farms.`,
    alternates: { canonical: `/shop/${category}` },
  };
}

function parseQuery(sp: Record<string, string | string[] | undefined>): ProductQuery {
  const maturity = ([] as string[])
    .concat((sp.maturity as string | string[]) ?? [])
    .filter(Boolean) as MaturityBucket[];
  const heat = ([] as string[])
    .concat((sp.heat as string | string[]) ?? [])
    .filter(Boolean) as ProductQuery["heat"];
  return {
    maturity: maturity.length ? maturity : undefined,
    heat: heat && heat.length ? heat : undefined,
    organic: sp.organic === "1",
    sort: (sp.sort as ProductQuery["sort"]) ?? "featured",
  };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ category: string }>;
  searchParams: SearchParams;
}) {
  const { category } = await params;
  const sp = await searchParams;
  const cat = await getCategoryBySlug(category);
  if (!cat) notFound();

  const query = parseQuery(sp);
  const [products, facets] = await Promise.all([
    getProductsInCategory(cat.id, query),
    getCategoryFacets(cat.id),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <nav className="text-sm text-stone">
        <a href="/" className="hover:text-moss">Home</a> <span className="px-1.5">/</span>
        <a href="/shop" className="hover:text-moss">Shop</a> <span className="px-1.5">/</span>
        <span className="text-ink">{cat.name}</span>
      </nav>

      <header className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-sand pb-6">
        <div>
          <p className="eyebrow">The catalog</p>
          <h1 className="mt-2 font-display text-5xl font-semibold">{cat.name}</h1>
          <p className="mt-2 text-sm text-stone">{products.length} varieties</p>
        </div>
        <SortSelect />
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[220px_1fr]">
        <ShopFilters maturity={facets.maturity} organicCount={facets.organicCount} heat={facets.heat} />

        <section>
          {products.length === 0 ? (
            <p className="rounded-card border border-sand bg-white p-10 text-center text-stone">
              No varieties match these filters.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              {products.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
