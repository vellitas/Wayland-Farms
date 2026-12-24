/**
 * Pure, client-safe product filtering/sorting for category pages. Kept free of any
 * database import so a category page can render its full product list once (ISR,
 * cached) and let the browser apply filters/sort from the URL with no server round
 * trip. The server loader (catalog.ts) imports the same helpers so the logic lives
 * in exactly one place.
 */
import type { MaturityBucket, Product, ProductQuery } from "./types";

// Maturity buckets (bucketed, not a slider, mobile-friendly per research).
export const MATURITY_BUCKETS: { key: MaturityBucket; label: string; test: (d: number) => boolean }[] = [
  { key: "early", label: "Early (under 65 days)", test: (d) => d < 65 },
  { key: "mid", label: "Mid (65–84 days)", test: (d) => d >= 65 && d < 85 },
  { key: "late", label: "Late (85+ days)", test: (d) => d >= 85 },
];

export function maturityBucket(d: number | null): MaturityBucket | null {
  if (d == null) return null;
  return MATURITY_BUCKETS.find((b) => b.test(d))?.key ?? null;
}

/** Apply a category query (filters + sort) to an already-loaded product list. */
export function filterAndSortProducts(products: Product[], query: ProductQuery = {}): Product[] {
  let items = products.slice();
  if (query.organic) items = items.filter((p) => p.organic);
  if (query.heat?.length) items = items.filter((p) => p.heat != null && query.heat!.includes(p.heat.level));
  if (query.maturity?.length) {
    items = items.filter((p) => {
      const b = maturityBucket(p.daysToMaturity);
      return b != null && query.maturity!.includes(b);
    });
  }
  switch (query.sort) {
    case "price-asc":
      return items.sort((a, b) => a.priceCents - b.priceCents);
    case "price-desc":
      return items.sort((a, b) => b.priceCents - a.priceCents);
    case "name":
      return items.sort((a, b) => a.name.localeCompare(b.name));
    case "maturity":
      return items.sort((a, b) => (a.daysToMaturity ?? 9999) - (b.daysToMaturity ?? 9999));
    default:
      return items.sort((a, b) => Number(b.inStock) - Number(a.inStock));
  }
}
