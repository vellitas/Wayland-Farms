import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getCategories,
  getProductBySlug,
  getProductsInCategory,
} from "@/lib/catalog";
import { excerpt, formatPrice } from "@/lib/format";
import { ProductCard } from "@/components/product-card";
import { AddToCart } from "@/components/add-to-cart";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) return { title: "Product" };
  return { title: p.name, description: excerpt(p.description) };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const categories = await getCategories();
  const primaryCat = categories.find((c) => product.categoryIds.includes(c.id));
  const related = primaryCat
    ? (await getProductsInCategory(primaryCat.id))
        .filter((p) => p.id !== product.id)
        .slice(0, 4)
    : [];

  const specs: { label: string; value: string }[] = [
    product.daysToMaturity != null
      ? { label: "Days to maturity", value: `${product.daysToMaturity} days` }
      : null,
    product.organic ? { label: "Growing", value: "Organic" } : null,
    { label: "SKU", value: product.sku },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <nav className="text-sm text-stone">
        <Link href="/" className="hover:text-moss">Home</Link>
        {primaryCat && (
          <>
            <span className="px-1">/</span>
            <Link href={`/shop/${primaryCat.slug}`} className="hover:text-moss">{primaryCat.name}</Link>
          </>
        )}
        <span className="px-1">/</span>
        <span className="text-ink">{product.name}</span>
      </nav>

      <div className="mt-6 grid gap-10 md:grid-cols-2">
        {/* Gallery */}
        <div className="relative aspect-square overflow-hidden rounded-card border border-sand bg-parchment">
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
            <div className="flex h-full items-center justify-center text-stone">No image</div>
          )}
        </div>

        {/* Buy box */}
        <div>
          {product.organic && (
            <span className="rounded-full bg-moss/10 px-2.5 py-1 text-xs font-medium text-moss-600">
              Organic
            </span>
          )}
          <h1 className="mt-3 font-display text-4xl font-semibold text-forest">{product.name}</h1>
          <p className="mt-3 text-2xl font-semibold text-ink">{formatPrice(product.priceCents)}</p>
          <p className="mt-1 text-sm text-stone">
            {product.inStock ? "In stock · ships in season" : "Currently sold out"}
          </p>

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
          </div>

          {/* Spec block — PDP as grower reference */}
          <dl className="mt-8 divide-y divide-sand border-y border-sand">
            {specs.map((s) => (
              <div key={s.label} className="flex justify-between py-3 text-sm">
                <dt className="text-stone">{s.label}</dt>
                <dd className="font-medium text-ink">{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Description = growing guide */}
      {product.description && (
        <section className="mt-14 max-w-3xl">
          <h2 className="font-display text-2xl font-semibold text-forest">About this variety</h2>
          <div
            className="prose mt-4 max-w-none text-ink/85 [&_p]:mb-4"
            dangerouslySetInnerHTML={{ __html: product.description }}
          />
        </section>
      )}

      {related.length > 0 && (
        <section className="mt-16">
          <h2 className="font-display text-2xl font-semibold text-forest">More from {primaryCat?.name}</h2>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
