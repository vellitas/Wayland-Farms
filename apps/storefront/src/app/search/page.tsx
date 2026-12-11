import type { Metadata } from "next";
import Link from "next/link";
import { searchProducts, getFeaturedProducts } from "@/lib/catalog";
import { ProductCard } from "@/components/product-card";

// Query pages are thin/infinite, so keep them out of the index.
export const metadata: Metadata = { title: "Search", robots: { index: false } };

const POPULAR = ["Carolina Reaper", "Habanero", "Cherry tomato", "Jalapeno", "Basil", "Sunflower"];

function PopularChips() {
  return (
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      {POPULAR.map((t) => (
        <Link key={t} href={`/search?q=${encodeURIComponent(t)}`} className="rounded-full border border-sand bg-white px-3 py-1.5 text-sm text-ink/80 hover:border-moss hover:text-moss">{t}</Link>
      ))}
      <Link href="/shop" className="rounded-full border border-moss/40 bg-moss/5 px-3 py-1.5 text-sm font-medium text-moss-600 hover:bg-moss hover:text-cream">Browse all seeds →</Link>
    </div>
  );
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const query = q.trim();
  const results = query ? await searchProducts(query, 48) : [];
  const needFallback = !query || results.length === 0;
  const featured = needFallback ? await getFeaturedProducts(8) : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <h1 className="text-center font-display text-4xl font-semibold text-forest">Search the catalog</h1>
      <form action="/search" className="mx-auto mt-6 max-w-xl">
        <input
          type="search"
          name="q"
          defaultValue={query}
          autoFocus={!query}
          placeholder="Search 1,000+ varieties…"
          className="w-full rounded-full border border-sand bg-white px-5 py-3 outline-none focus:border-moss"
        />
      </form>

      {!query ? (
        <section className="mx-auto mt-10 max-w-xl text-center">
          <p className="text-stone">Looking for something specific? Try a variety, a crop, or a flavor. A few popular searches:</p>
          <PopularChips />
        </section>
      ) : results.length === 0 ? (
        <section className="mx-auto mt-10 max-w-xl text-center">
          <p className="text-lg text-ink">No matches for &ldquo;{query}&rdquo;.</p>
          <p className="mt-2 text-stone">Try fewer or different words, check the spelling, or start from a popular search:</p>
          <PopularChips />
        </section>
      ) : (
        <p className="mt-8 text-sm text-stone">
          {results.length} result{results.length === 1 ? "" : "s"} for &ldquo;{query}&rdquo;
        </p>
      )}

      {results.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {results.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}

      {needFallback && featured.length > 0 && (
        <section className="mt-16">
          <h2 className="font-display text-2xl font-semibold text-forest">{query ? "You might like" : "Popular right now"}</h2>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {featured.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        </section>
      )}
    </div>
  );
}
