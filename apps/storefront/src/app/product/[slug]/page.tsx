import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getAllProductSlugs,
  getBundleComponents,
  getCategories,
  getGuideForProduct,
  getProductBySlug,
  getProductsInCategory,
} from "@/lib/catalog";
import { excerpt, formatPrice } from "@/lib/format";
import { HEAT_LEVELS, formatSHU } from "@/lib/types";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { resolveCropGuide } from "@/lib/crop-guides";
import { ProductCard } from "@/components/product-card";
import { AddToCart } from "@/components/add-to-cart";
import { SaveButton } from "@/components/save-button";
import { BotanicalRule } from "@/components/botanical";

// Prebuild every product page as static HTML (served from the CDN, ~0 function CPU),
// revalidating hourly so price/stock edits still flow through.
export const revalidate = 3600;
export async function generateStaticParams() {
  return (await getAllProductSlugs()).map(({ slug }) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) return { title: "Product" };
  // Prefer the editor-managed SEO fields; fall back to name + description excerpt.
  const title = p.seoTitle?.trim() || p.name;
  const description =
    p.seoDescription?.trim() || excerpt(p.description) || `${p.name}, heirloom & rare seeds from Wayland Farms.`;
  return {
    title,
    description,
    alternates: { canonical: `/product/${slug}` },
    openGraph: {
      type: "website",
      title,
      description,
      images: p.imageUrl ? [{ url: p.imageUrl }] : undefined,
    },
  };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const bundleItems = await getBundleComponents(product.id);
  const varietyGuide = await getGuideForProduct(product.id);
  const categories = await getCategories();
  const primaryCat = categories.find((c) => product.categoryIds.includes(c.id));
  const related = primaryCat
    ? (await getProductsInCategory(primaryCat.id)).filter((p) => p.id !== product.id).slice(0, 4)
    : [];

  const productCats = categories.filter((c) => product.categoryIds.includes(c.id));
  const guide = resolveCropGuide(productCats.flatMap((c) => [c.slug, c.name]));
  // Honey (category) and chile powders (POW. SKU) are food, not seed: no seed FAQs/badges.
  const isFood = productCats.some((c) => c.name === "Honey") || product.sku.startsWith("POW.");

  const specs: { label: string; value: string }[] = [
    product.heat
      ? { label: "Heat", value: `${HEAT_LEVELS.find((h) => h.key === product.heat!.level)?.label ?? ""} · ${formatSHU(product.heat)}` }
      : null,
    product.daysToMaturity != null
      ? { label: "Days to maturity", value: `${product.daysToMaturity} days` }
      : null,
    guide?.sun ? { label: "Sun", value: guide.sun } : null,
    guide?.spacing ? { label: "Spacing", value: guide.spacing } : null,
    guide?.germDays ? { label: "Germination", value: guide.germDays } : null,
    product.organic ? { label: "Growing", value: "Certified Organic" } : null,
    primaryCat ? { label: "Type", value: primaryCat.name } : null,
    { label: "SKU", value: product.sku },
  ].filter(Boolean) as { label: string; value: string }[];

  // Per-seed value growers want to see.
  const perSeed = product.seedCount && product.seedCount > 0 ? product.priceCents / product.seedCount / 100 : null;

  // Data-backed FAQs (also power FAQPage schema). Only truthful brand constants and
  // facts we actually hold, no open-pollinated/save-seed claim since some varieties are F1.
  const faqs: { q: string; a: string }[] = [];
  if (isFood) {
    // Food items (honey, chile powder): no seed/planting questions.
    faqs.push({ q: `Where does ${product.name} ship from?`, a: "Everything ships from our small family farm in Florida, in the USA." });
  } else {
    if (product.seedCount) faqs.push({ q: `How many seeds are in a packet of ${product.name}?`, a: `Each packet contains about ${product.seedCount} seeds in a resealable packet with planting guidance.` });
    faqs.push({ q: "Are these seeds untreated and non-GMO?", a: "Yes. Every variety we sell is untreated and non-GMO, grown and shipped in the USA by our family farm in Florida." });
    if (product.daysToMaturity) faqs.push({ q: `How long until ${product.name} is ready to harvest?`, a: `Expect roughly ${product.daysToMaturity} days to maturity from transplant, depending on your climate and growing conditions.` });
    if (guide?.startIndoors) faqs.push({ q: `When should I start ${product.name} seeds?`, a: `${guide.startIndoors}. Always check your local last-frost date and USDA zone.` });
  }

  const productLd = {
    "@type": "Product",
    name: product.name,
    description: excerpt(product.description) || product.name,
    image: product.imageUrl ? [product.imageUrl] : undefined,
    sku: product.sku,
    brand: { "@type": "Brand", name: SITE_NAME },
    category: primaryCat?.name,
    offers: {
      "@type": "Offer",
      url: `${SITE_URL}/product/${product.slug}`,
      priceCurrency: "USD",
      price: (product.priceCents / 100).toFixed(2),
      availability: product.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
  };
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      productLd,
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <nav className="text-sm text-stone">
        <Link href="/" className="hover:text-moss">Home</Link>
        {primaryCat && (
          <>
            <span className="px-1.5">/</span>
            <Link href={`/shop/${primaryCat.slug}`} className="hover:text-moss">{primaryCat.name}</Link>
          </>
        )}
        <span className="px-1.5">/</span>
        <span className="text-ink">{product.name}</span>
      </nav>

      <div className="mt-6 grid gap-12 md:grid-cols-2">
        {/* Gallery, framed like the hero */}
        <div className="relative">
          <div className="absolute -inset-2 -z-10 rounded-[1.1rem] bg-sand/60" />
          <div className="relative aspect-square overflow-hidden rounded-card bg-parchment ring-1 ring-forest/10">
            {product.imageUrl ? (
              <Image
                src={product.imageUrl}
                alt={product.name}
                fill
                sizes="(max-width: 768px) 100vw, 50vw"
                className="object-cover"
                priority
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-stone">
                <span className="text-4xl" aria-hidden>🌱</span>
                <span className="text-sm font-medium">Photo coming soon</span>
              </div>
            )}
          </div>
        </div>

        {/* Buy box */}
        <div className="md:pt-4">
          {primaryCat && <p className="eyebrow">{primaryCat.name}</p>}
          <h1 className="mt-3 font-display text-4xl font-semibold leading-tight md:text-5xl">{product.name}</h1>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-2xl font-semibold text-ink">{formatPrice(product.priceCents)}</span>
            {product.organic && (
              <span className="rounded-full bg-moss/10 px-2.5 py-1 text-xs font-medium text-moss-600">Organic</span>
            )}
          </div>
          {perSeed != null && (
            <p className="mt-1 text-sm text-stone">
              <span className="font-medium text-ink">${perSeed.toFixed(2)} per seed</span> · about {product.seedCount} seeds per packet
            </p>
          )}
          <p className="mt-1 text-sm text-stone">
            {product.inStock ? "In stock · ships in season" : "Currently sold out"}
          </p>

          {/* Trust signals (brand constants), seed terms for seed, food-appropriate for food */}
          <div className="mt-3 flex flex-wrap gap-2">
            {(isFood ? ["From the USA", "Small family farm"] : ["Grown in the USA", "Untreated", "Non-GMO"]).map((t) => (
              <span key={t} className="rounded-full border border-moss/30 bg-moss/5 px-2.5 py-1 text-xs font-medium text-moss-600">{t}</span>
            ))}
          </div>

          <div className="mt-6 max-w-xs">
            <AddToCart
              product={{
                productId: product.id,
                slug: product.slug,
                name: product.name,
                imageUrl: product.imageUrl,
                priceCents: product.priceCents,
                inStock: product.inStock,
              }}
            />
            <div className="mt-3">
              <SaveButton
                variant="full"
                item={{ productId: product.id, slug: product.slug, name: product.name, imageUrl: product.imageUrl, priceCents: product.priceCents, daysToMaturity: product.daysToMaturity }}
              />
            </div>
          </div>

          {/* What's inside a bundle */}
          {bundleItems.length > 0 && (
            <div className="mt-8 rounded-card border border-moss/30 bg-moss/5 p-5">
              <p className="eyebrow">In this collection</p>
              <ul className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {bundleItems.map((b) => (
                  <li key={b.slug} className="flex gap-2 text-sm text-ink">
                    <span className="text-sage">🌱</span>
                    <Link href={`/product/${b.slug}`} className="hover:text-moss">{b.name}</Link>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-stone">{bundleItems.length} full seed packets, one collection.</p>
            </div>
          )}

          {/* At a glance */}
          <div className="mt-8 rounded-card border border-sand bg-white p-5">
            <p className="eyebrow">At a glance</p>
            <dl className="mt-3 divide-y divide-sand">
              {specs.map((s) => (
                <div key={s.label} className="flex justify-between py-2.5 text-sm">
                  <dt className="text-stone">{s.label}</dt>
                  <dd className="font-medium text-ink">{s.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      {/* Description = growing notes */}
      {product.description && (
        <section className="mt-16">
          <p className="eyebrow">Grower's notes</p>
          <h2 className="mt-2 font-display text-3xl font-semibold">About {product.name}</h2>
          <div className="prose mt-5" dangerouslySetInnerHTML={{ __html: product.description }} />
        </section>
      )}

      {/* Variety Grower's Guide cross-link (authoritative long-form, promotes depth) */}
      {varietyGuide && (
        <section className="mt-16 rounded-card border border-moss/30 bg-moss/5 p-6 md:p-8">
          <p className="eyebrow text-moss-600">In the Journal</p>
          <h2 className="mt-2 font-display text-2xl font-semibold text-forest">
            <Link href={`/journal/${varietyGuide.slug}`} className="hover:text-moss">{varietyGuide.title}</Link>
          </h2>
          <p className="mt-2 text-ink/80">
            A complete grower's guide to this variety: origin, flavor and kitchen uses, and how to grow it well from seed.
          </p>
          <Link href={`/journal/${varietyGuide.slug}`} className="mt-3 inline-block text-sm font-medium text-moss hover:underline">
            Read the guide →
          </Link>
        </section>
      )}

      {/* How to grow, crop-level guidance */}
      {guide && (
        <section className="mt-16 rounded-card bg-parchment p-8 md:p-12">
          <p className="eyebrow">Growing guide</p>
          <h2 className="mt-2 font-display text-3xl font-semibold">How to grow {guide.crop.toLowerCase()}</h2>
          <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-3 md:grid-cols-5">
            {[
              { l: "Sun", v: guide.sun },
              { l: "Start", v: guide.startIndoors },
              { l: "Germination", v: guide.germTemp ? `${guide.germTemp}, ${guide.germDays ?? ""}`.trim().replace(/,$/, "") : guide.germDays },
              { l: "Spacing", v: guide.spacing },
              { l: "Sow depth", v: guide.depth },
            ]
              .filter((x) => x.v)
              .map((x) => (
                <div key={x.l}>
                  <dt className="eyebrow">{x.l}</dt>
                  <dd className="mt-1 font-medium text-forest">{x.v}</dd>
                </div>
              ))}
          </dl>
          <ul className="mt-6 space-y-2 text-ink/85">
            {guide.tips.map((t) => (
              <li key={t} className="flex gap-2">
                <span className="text-sage">•</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-sm text-stone">
            General guidance for {guide.crop.toLowerCase()}. Always check your local last-frost date and USDA zone.
          </p>
        </section>
      )}

      {faqs.length > 0 && (
        <section className="mt-16">
          <p className="eyebrow">Questions</p>
          <h2 className="mt-2 font-display text-3xl font-semibold">Frequently asked</h2>
          <dl className="mt-6 max-w-3xl divide-y divide-sand border-t border-sand">
            {faqs.map((f) => (
              <div key={f.q} className="py-4">
                <dt className="font-medium text-ink">{f.q}</dt>
                <dd className="mt-1.5 text-ink/85">{f.a}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {related.length > 0 && (
        <section className="mt-16">
          <BotanicalRule className="mb-12" />
          <h2 className="font-display text-3xl font-semibold">More from {primaryCat?.name}</h2>
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
