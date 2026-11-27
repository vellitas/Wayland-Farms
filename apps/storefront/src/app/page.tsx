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
      {/* Hero — grower storytelling, per Baker Creek's model */}
      <section className="bg-parchment">
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-16 md:grid-cols-2 md:py-24">
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest text-clay">New for 2027</p>
            <h1 className="mt-3 font-display text-5xl font-semibold leading-tight text-forest md:text-6xl">
              Seeds with a story worth growing.
            </h1>
            <p className="mt-5 max-w-md text-lg text-stone">
              Rare chiles, heirloom tomatoes, and open-pollinated vegetables — selected
              for flavor and color, tested for germination, grown in Vermont.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/shop/chile"
                className="rounded-full bg-moss px-6 py-3 font-medium text-cream transition hover:bg-moss-600"
              >
                Shop Chiles
              </Link>
              <Link
                href="/shop/tomato"
                className="rounded-full border border-forest px-6 py-3 font-medium text-forest transition hover:bg-forest hover:text-cream"
              >
                Shop Tomatoes
              </Link>
            </div>
          </div>
          <div className="aspect-[4/3] rounded-card bg-[url('https://d2j6dbq0eux0bg.cloudfront.net/images/44871590/2712447708.jpg')] bg-cover bg-center shadow-xl shadow-forest/10" />
        </div>
      </section>

      {/* Trust bar */}
      <section className="border-y border-sand bg-cream">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-4 px-4 py-6 text-center text-sm font-medium text-forest md:grid-cols-4">
          <div>🌱 Non-GMO Safe Seed Pledge</div>
          <div>🧬 Heirloom & Open-Pollinated</div>
          <div>✅ Germination Tested</div>
          <div>📦 Flat-Rate Seed Shipping</div>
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
