import Link from "next/link";
import { notFound } from "next/navigation";
import { db, eq, schema } from "@wayland/db";
import { ProductForm } from "@/app/admin/products/product-form";
import { InventoryPanel } from "./inventory-panel";
import type { ProductInput } from "@/app/admin/actions";

export const dynamic = "force-dynamic";

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await db.query.products.findFirst({
    where: eq(schema.products.id, id),
    with: { variants: { limit: 1 }, images: { columns: { url: true, position: true } } },
  });
  if (!p) notFound();
  const v = p.variants[0];
  const primaryImage = (p.images ?? []).slice().sort((a, b) => a.position - b.position)[0]?.url ?? "";

  const initial: ProductInput = {
    name: p.name,
    slug: p.slug,
    supplier: p.supplier ?? "",
    supplierUrl: p.supplierUrl ?? "",
    sku: p.sku,
    price: ((p.priceFromCents ?? v?.priceCents ?? 0) / 100).toString(),
    compareAt: p.compareAtPriceCents ? (p.compareAtPriceCents / 100).toString() : "",
    cost: v?.costCents != null ? (v.costCents / 100).toString() : "",
    stock: (v?.stock ?? 0).toString(),
    seedCount: v?.seedCount != null ? v.seedCount.toString() : "",
    weightGrams: v?.weightGrams != null ? v.weightGrams.toString() : "",
    enabled: p.enabled,
    featured: p.featured,
    organic: p.organic,
    shortDescription: p.shortDescription ?? "",
    description: p.description ?? "",
    daysToMaturity: p.daysToMaturity?.toString() ?? "",
    sun: p.sun ?? "",
    latinName: p.latinName ?? "",
    hardinessZones: p.hardinessZones ?? "",
    seoTitle: p.seoTitle ?? "",
    seoDescription: p.seoDescription ?? "",
    imageUrl: primaryImage,
  };

  return (
    <div>
      <Link href="/admin/products" className="text-sm text-stone hover:text-moss">← Products</Link>
      <h1 className="mt-2 font-display text-3xl font-semibold text-forest">Edit product</h1>
      <p className="mt-1 text-sm text-stone">
        {p.name} · <a href={`/product/${p.slug}`} target="_blank" rel="noreferrer" className="text-moss hover:underline">view on store ↗</a>
      </p>
      {v && (
        <div className="mt-6">
          <InventoryPanel variantId={v.id} stock={v.stock} amazonStock={v.amazonStock} />
        </div>
      )}
      <div className="mt-6">
        {/* key on stock so a Send-to-FBA transfer remounts the form with the fresh local count */}
        <ProductForm key={v?.stock ?? 0} productId={id} initial={initial} />
      </div>
    </div>
  );
}
