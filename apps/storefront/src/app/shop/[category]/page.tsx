import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { Product } from "@/lib/types";
import {
  getCategories,
  getCategoryBySlug,
  getCategoryFacets,
  getCategoryProducts,
} from "@/lib/catalog";
import { CategoryBrowser } from "@/components/category-browser";
import { ProductCard } from "@/components/product-card";
import { filterAndSortProducts } from "@/lib/product-filter";

// Prebuild each category as static HTML; the browser applies filters/sort client-side
// from the URL, so category pages no longer re-render server-side per filter change.
export const revalidate = 3600;
export async function generateStaticParams() {
  return (await getCategories()).map((c) => ({ category: c.slug }));
}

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

// Static, SEO-complete fallback: the full product grid (unfiltered) rendered server-side.
// This is what ships in the prerendered HTML and what crawlers/no-JS clients see; the
// interactive CategoryBrowser replaces it on hydration. Keeps the client island's
// useSearchParams() out of the static shell (required for prerendering).
function CategoryShell({ name, products }: { name: string; products: Product[] }) {
  return (
    <>
      <header className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-sand pb-6">
        <div>
          <p className="eyebrow">The catalog</p>
          <h1 className="mt-2 font-display text-5xl font-semibold">{name}</h1>
          <p className="mt-2 text-sm text-stone">{products.length} varieties</p>
        </div>
      </header>
      <div className="mt-8 grid gap-10 lg:grid-cols-[220px_1fr]">
        <div aria-hidden />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {filterAndSortProducts(products, {}).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </div>
    </>
  );
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category } = await params;
  const cat = await getCategoryBySlug(category);
  if (!cat) notFound();

  const [products, facets] = await Promise.all([
    getCategoryProducts(cat.id),
    getCategoryFacets(cat.id),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <nav className="text-sm text-stone">
        <a href="/" className="hover:text-moss">Home</a> <span className="px-1.5">/</span>
        <a href="/shop" className="hover:text-moss">Shop</a> <span className="px-1.5">/</span>
        <span className="text-ink">{cat.name}</span>
      </nav>

      <Suspense fallback={<CategoryShell name={cat.name} products={products} />}>
        <CategoryBrowser categoryName={cat.name} products={products} facets={facets} />
      </Suspense>
    </div>
  );
}
