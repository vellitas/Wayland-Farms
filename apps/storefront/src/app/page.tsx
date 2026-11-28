import Link from "next/link";
import { getFeaturedCategories, getFeaturedProducts } from "@/lib/catalog";
import { ProductCard } from "@/components/product-card";

export const revalidate = 300;

export default async function HomePage() {
  const [categories, featured] = await Promise.all([
    getFeaturedCategories(8),
    getFeaturedProducts(8),
  ]);

  return (
    <>
      {/* Hero */}
      <section className="bg-parchment">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-20 md:grid-cols-[1.1fr_1fr] md:py-28">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-clay">
              Rare &amp; heirloom seeds
            </p>
            <h1 className="mt-4 font-display text-5xl font-semibold leading-[1.05] tracking-tight text-forest md:text-7xl">
              Seeds with a{" "}
              <em className="font-normal italic text-moss">story</em> worth growing.
            </h1>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-stone">
              Rare chiles, heirloom tomatoes, and open-pollinated vegetables —
              hand-selected for flavor, color, and the home garden.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link
                href="/shop/chile"
                className="rounded-full bg-moss px-7 py-3.5 font-medium text-cream shadow-sm transition hover:bg-moss-600"
              >
                Shop chiles
              </Link>
              <Link
                href="/shop"
                className="rounded-full border border-forest/30 px-7 py-3.5 font-medium text-forest transition hover:border-forest hover:bg-forest hover:text-cream"
              >
                Browse all seeds
              </Link>
            </div>
          </div>
          <div className="relative">
            <div className="absolute -inset-3 -z-10 rounded-[1.4rem] bg-sand/70" />
            <div className="aspect-[4/5] rounded-card bg-[url('https://d2j6dbq0eux0bg.cloudfront.net/images/44871590/2712447708.jpg')] bg-cover bg-center shadow-2xl shadow-forest/15 ring-1 ring-forest/10" />
          </div>
        </div>
      </section>

      {/* Credibility band — real catalog figures, not marketing claims */}
      <section className="border-y border-sand bg-cream">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-10 gap-y-2 px-4 py-6 text-sm text-forest">
          <span><strong className="font-semibold">1,000+</strong> seed varieties</span>
          <span className="hidden h-4 w-px bg-sand sm:block" />
          <span><strong className="font-semibold">200+</strong> rare chiles</span>
          <span className="hidden h-4 w-px bg-sand sm:block" />
          <span><strong className="font-semibold">190+</strong> tomatoes</span>
          <span className="hidden h-4 w-px bg-sand sm:block" />
          <span>Open-pollinated &amp; organic selections</span>
        </div>
      </section>

      {/* Shop by crop */}
      <section className="mx-auto max-w-7xl px-4 py-16">
        <div className="flex items-end justify-between">
          <h2 className="font-display text-3xl font-semibold text-forest">Shop by crop</h2>
          <Link href="/shop" className="text-sm font-medium text-moss hover:underline">
            View all →
          </Link>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {categories.map((c) => (
            <Link
              key={c.id}
              href={`/shop/${c.slug}`}
              className="group flex items-center justify-between rounded-card border border-sand bg-white px-5 py-6 transition hover:border-moss hover:shadow-md"
            >
              <span className="font-display text-lg text-forest group-hover:text-moss">{c.name}</span>
              <span className="text-sm text-stone">{c.productCount}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured rail */}
      <section className="mx-auto max-w-7xl px-4 pb-20">
        <h2 className="font-display text-3xl font-semibold text-forest">Fresh picks</h2>
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {featured.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>
    </>
  );
}
