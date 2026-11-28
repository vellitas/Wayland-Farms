import Link from "next/link";
import type { Metadata } from "next";
import { getCategoryBySlug, getHotPepperCollection } from "@/lib/catalog";
import { SITE_URL } from "@/lib/site";
import { ProductCard } from "@/components/product-card";
import { BotanicalRule } from "@/components/botanical";

export const revalidate = 300;

const TITLE = "The Year of the Hot Pepper · 2026";
const DEK =
  "2026 has been named the Year of the Hot Pepper. For a house built on rare and heirloom chiles, this is the collection we were made for.";

export const metadata: Metadata = {
  title: TITLE,
  description: DEK,
  alternates: { canonical: "/collections/year-of-the-hot-pepper" },
  openGraph: { type: "website", title: TITLE, description: DEK },
};

export default async function HotPepperCollectionPage() {
  const [products, chile] = await Promise.all([
    getHotPepperCollection(24),
    getCategoryBySlug("chile"),
  ]);
  const count = chile?.productCount ?? products.length;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: TITLE,
    description: DEK,
    url: `${SITE_URL}/collections/year-of-the-hot-pepper`,
    isPartOf: { "@type": "WebSite", name: "Wayland Farms", url: SITE_URL },
  };

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Editorial hero */}
      <section className="bg-forest text-cream">
        <div className="mx-auto max-w-7xl px-4 py-20 md:py-28">
          <p className="eyebrow text-ochre">2026 · The Year of the Hot Pepper</p>
          <h1 className="mt-4 max-w-3xl font-display text-5xl font-semibold leading-[1.05] md:text-6xl">
            The year the chile takes <em className="font-normal italic text-sage">center stage.</em>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-cream/85">
            The garden world has declared 2026 the Year of the Hot Pepper — and few seed houses have
            spent as long chasing chiles as we have. Smoky Oaxacan pasillas, fruity habaneros, fierce
            superhots, and the quiet workhorses that define a cuisine. These are the ones to grow
            this year, led by the varieties our growers reach for most.
          </p>
          <p className="mt-6 text-sm font-medium uppercase tracking-wide text-ochre">
            {count}+ chile varieties · heirloom &amp; open-pollinated · chosen for flavor and heat
          </p>
        </div>
      </section>

      {/* The collection */}
      <section className="mx-auto max-w-7xl px-4 py-16">
        {products.length === 0 ? (
          <p className="text-stone">This collection is being replanted — check back shortly.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}

        <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link
            href="/shop/chile"
            className="rounded-full bg-moss px-7 py-3.5 font-medium text-cream transition hover:bg-moss-600"
          >
            Browse all {count}+ chiles
          </Link>
          <Link
            href="/journal/when-to-start-seeds-indoors"
            className="font-medium text-moss underline-offset-4 hover:underline"
          >
            When to start chiles indoors →
          </Link>
        </div>
      </section>

      {/* Why grow hot peppers now — editorial / GEO content */}
      <section className="border-t border-sand bg-parchment">
        <div className="mx-auto max-w-3xl px-4 py-16">
          <BotanicalRule className="mb-10" />
          <p className="eyebrow">Why this is the year</p>
          <h2 className="mt-2 font-display text-3xl font-semibold">A good year to grow heat</h2>
          <div className="prose mt-5">
            <p>
              Hot peppers reward patience. Most want a long, warm season, so they&rsquo;re among the
              first seeds to start indoors — often eight to ten weeks before your last frost. Start
              early, give them bottom heat to germinate, and you&rsquo;ll be setting out strong
              transplants when the soil finally warms.
            </p>
            <p>
              Growing from seed is also the only way to reach the varieties that never make it to a
              nursery flat — the regional landraces, the heirlooms carried down through families, the
              superhots bred by obsessive growers. That rarity is the whole point, and it&rsquo;s
              what this collection is built around.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
