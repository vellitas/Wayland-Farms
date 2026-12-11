import Image from "next/image";
import Link from "next/link";
import { getFeaturedCategoryTiles, getFeaturedProducts } from "@/lib/catalog";
import { getPublishedPosts } from "@/lib/journal";
import { ProductCard } from "@/components/product-card";
import { BotanicalRule, Sprig } from "@/components/botanical";

export const revalidate = 300;

export default async function HomePage() {
  const [tiles, featured, allPosts] = await Promise.all([
    getFeaturedCategoryTiles(6),
    getFeaturedProducts(8),
    getPublishedPosts(), // merges published DB posts (incl. the scheduled drip) with the originals
  ]);
  const posts = allPosts.slice(0, 3);

  return (
    <>
      {/* Hero */}
      <section className="bg-parchment">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-20 md:grid-cols-[1.1fr_1fr] md:py-28">
          <div>
            <p className="eyebrow">Rare &amp; heirloom seeds</p>
            <h1 className="mt-4 font-display text-5xl font-semibold leading-[1.04] md:text-7xl">
              Seeds with a{" "}
              <em className="font-normal italic text-moss">story</em> worth growing.
            </h1>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-stone">
              Rare chiles, heirloom tomatoes, and open-pollinated vegetables:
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
            <ul className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-forest/80">
              {["Grown & shipped in the USA", "Untreated & non-GMO", "Small family farm"].map((t) => (
                <li key={t} className="flex items-center gap-1.5"><span className="text-sage" aria-hidden>✓</span> {t}</li>
              ))}
            </ul>
          </div>
          <div className="relative">
            <div className="absolute -inset-3 -z-10 rounded-[1.4rem] bg-sand/70" />
            <div className="aspect-[4/5] rounded-card bg-[url('https://d2j6dbq0eux0bg.cloudfront.net/images/44871590/2712447708.jpg')] bg-cover bg-center shadow-2xl shadow-forest/15 ring-1 ring-forest/10" />
          </div>
        </div>
      </section>

      {/* Credibility band, real catalog figures */}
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

      {/* Seasonal campaign feature, 2026 Year of the Hot Pepper */}
      <section className="mx-auto max-w-7xl px-4 py-20">
        <div className="grid items-center gap-10 rounded-card bg-forest px-8 py-12 text-cream md:grid-cols-[1fr_1.2fr] md:px-14">
          <div>
            <Sprig className="h-8 w-8 text-sage" />
            <p className="eyebrow mt-4 text-ochre">2026 · Year of the Hot Pepper</p>
            <h2 className="mt-3 font-display text-4xl font-semibold text-cream">Our year has arrived.</h2>
          </div>
          <div>
            <p className="text-lg leading-relaxed text-cream/85">
              The garden world has named 2026 the Year of the Hot Pepper, and with 200+ rare and
              heirloom chiles, from smoky pasillas to fierce superhots, this is the collection we
              were built for. Start them indoors now for a season of heat.
            </p>
            <div className="mt-6 flex flex-wrap gap-4">
              <Link href="/collections/year-of-the-hot-pepper" className="rounded-full bg-ochre px-6 py-3 font-medium text-forest transition hover:bg-ochre/90">
                Explore the collection →
              </Link>
              <Link href="/journal/when-to-start-seeds-indoors" className="font-medium text-cream/90 underline-offset-4 hover:underline">
                Seed-starting guide →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Shop by crop, image tiles */}
      <section className="mx-auto max-w-7xl px-4 pb-6">
        <div className="flex items-end justify-between">
          <div>
            <p className="eyebrow">The catalog</p>
            <h2 className="mt-2 font-display text-4xl font-semibold">Shop by crop</h2>
          </div>
          <Link href="/shop" className="text-sm font-medium text-moss hover:underline">View all →</Link>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {tiles.map(({ category, imageUrl }) => (
            <Link
              key={category.id}
              href={`/shop/${category.slug}`}
              className="group relative aspect-[4/3] overflow-hidden rounded-card bg-forest"
            >
              {imageUrl && (
                <Image
                  src={imageUrl}
                  alt={category.name}
                  fill
                  sizes="(max-width: 640px) 50vw, 33vw"
                  className="object-cover opacity-80 transition duration-500 group-hover:scale-105 group-hover:opacity-90"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-forest/80 via-forest/20 to-transparent" />
              <div className="absolute bottom-0 left-0 p-5">
                <h3 className="font-display text-2xl font-semibold text-cream">{category.name}</h3>
                <p className="text-sm text-cream/80">{category.productCount} varieties</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured varieties */}
      <section className="mx-auto max-w-7xl px-4 py-16">
        <BotanicalRule className="mb-12" />
        <div className="flex items-end justify-between">
          <div>
            <p className="eyebrow">Hand-selected</p>
            <h2 className="mt-2 font-display text-4xl font-semibold">Featured varieties</h2>
          </div>
          <Link href="/shop" className="text-sm font-medium text-moss hover:underline">Shop all →</Link>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {featured.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      {/* From the Journal */}
      <section className="border-t border-sand bg-parchment">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <div className="flex items-end justify-between">
            <div>
              <p className="eyebrow">The Journal</p>
              <h2 className="mt-2 font-display text-4xl font-semibold">Growing guides</h2>
            </div>
            <Link href="/journal" className="text-sm font-medium text-moss hover:underline">All guides →</Link>
          </div>
          <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {posts.map((p) => (
              <article key={p.slug}>
                <p className="eyebrow">{p.category}</p>
                <h3 className="mt-2 font-display text-2xl font-semibold leading-snug">
                  <Link href={`/journal/${p.slug}`} className="hover:text-moss">{p.title}</Link>
                </h3>
                <p className="mt-3 text-stone">{p.dek}</p>
                <Link href={`/journal/${p.slug}`} className="mt-3 inline-block text-sm font-medium text-moss hover:underline">
                  Read guide →
                </Link>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
