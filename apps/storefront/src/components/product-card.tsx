import Image from "next/image";
import Link from "next/link";
import type { Product } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import { SaveButton } from "@/components/save-button";
import { CompareToggle } from "@/components/compare-toggle";

const HEAT_META: Record<string, { label: string; flames: string }> = {
  mild: { label: "Mild", flames: "🌶" },
  medium: { label: "Medium", flames: "🌶🌶" },
  hot: { label: "Hot", flames: "🌶🌶🌶" },
  very_hot: { label: "Very hot", flames: "🌶🌶🌶🌶" },
  superhot: { label: "Superhot", flames: "🌶🌶🌶🌶🌶" },
};

export function ProductCard({ product }: { product: Product }) {
  const perSeed = product.seedCount && product.seedCount > 0 ? product.priceCents / product.seedCount / 100 : null;
  return (
    <Link
      href={`/product/${product.slug}`}
      className="group flex flex-col overflow-hidden rounded-card border border-sand bg-white transition hover:shadow-lg hover:shadow-forest/5"
    >
      <div className="relative aspect-square overflow-hidden bg-parchment">
        <SaveButton item={{ productId: product.id, slug: product.slug, name: product.name, imageUrl: product.imageUrl, priceCents: product.priceCents, daysToMaturity: product.daysToMaturity }} />
        {product.imageUrl ? (
          <Image
            src={product.imageUrl}
            alt={product.name}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            className="object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-stone">
            <span className="text-2xl" aria-hidden>🌱</span>
            <span className="text-xs font-medium">Photo coming soon</span>
          </div>
        )}
        {!product.inStock && (
          <span className="absolute left-3 top-3 rounded-full bg-ink/80 px-2.5 py-1 text-xs font-medium text-cream">
            Sold out
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        {/* Spec row on the card, the thing Johnny's hides. */}
        <div className="mb-1.5 flex flex-wrap gap-1.5 text-[11px]">
          {product.heat && (
            <span className="rounded-full bg-clay/10 px-2 py-0.5 font-medium text-clay" title={`${product.heat.shuHigh.toLocaleString()} SHU`}>
              {HEAT_META[product.heat.level]?.flames} {HEAT_META[product.heat.level]?.label}
            </span>
          )}
          {product.organic && (
            <span className="rounded-full bg-moss/10 px-2 py-0.5 font-medium text-moss-600">Organic</span>
          )}
          {product.daysToMaturity != null && (
            <span className="rounded-full bg-sand px-2 py-0.5 font-medium text-ink/70">
              {product.daysToMaturity} days
            </span>
          )}
        </div>

        <h3 className="font-display text-base leading-snug text-forest group-hover:text-moss">
          {product.name}
        </h3>

        <div className="mt-auto flex items-end justify-between pt-3">
          <div>
            <p className="text-sm font-semibold text-ink">{formatPrice(product.priceCents)}</p>
            {perSeed != null && <p className="text-[11px] leading-tight text-stone">${perSeed.toFixed(2)} / seed</p>}
          </div>
          <CompareToggle item={{ productId: product.id, slug: product.slug, name: product.name, imageUrl: product.imageUrl, priceCents: product.priceCents, daysToMaturity: product.daysToMaturity, organic: product.organic, heat: product.heat }} />
        </div>
      </div>
    </Link>
  );
}
