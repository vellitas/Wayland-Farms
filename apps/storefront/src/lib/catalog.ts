/**
 * Catalog data source.
 *
 * TODAY: reads the Ecwid migration snapshot (data/ecwid-export/<latest>/) so the
 * storefront runs against real data before the database is wired up.
 *
 * LATER: replace the body of these functions with Drizzle queries against
 * Supabase. The exported function signatures are the contract — pages don't
 * change when the backing store does.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Category, MaturityBucket, Product, ProductQuery } from "./types";

// ---- snapshot loading -----------------------------------------------------

function findSnapshotDir(): string | null {
  // Walk up from cwd looking for data/ecwid-export, then pick the newest stamp.
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, "data", "ecwid-export");
    if (existsSync(candidate)) {
      const stamps = readdirSync(candidate, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
      const latest = stamps.at(-1);
      if (latest) return join(candidate, latest);
    }
    dir = dirname(dir);
  }
  return null;
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

type RawCategory = { id: number; parentId?: number; name: string; productCount?: number };
type RawProduct = {
  id: number;
  sku: string;
  name: string;
  price?: number;
  description?: string;
  imageUrl?: string;
  categoryIds?: number[];
  enabled?: boolean;
  inStock?: boolean;
  quantity?: number;
  unlimited?: boolean;
};

function parseMaturity(text: string): number | null {
  const m = text.replace(/<[^>]+>/g, " ").match(/(\d{2,3})\s*(?:-\s*\d{2,3}\s*)?days/i);
  return m?.[1] ? parseInt(m[1], 10) : null;
}

// Load + normalize once per server process.
let cache: { categories: Category[]; products: Product[] } | null = null;

function load(): { categories: Category[]; products: Product[] } {
  if (cache) return cache;
  const dir = findSnapshotDir();
  if (!dir) {
    console.warn("[catalog] No Ecwid snapshot found — run `pnpm ecwid:export`.");
    cache = { categories: [], products: [] };
    return cache;
  }

  const rawCats: RawCategory[] = JSON.parse(readFileSync(join(dir, "categories.json"), "utf8"));
  const rawProds: RawProduct[] = JSON.parse(readFileSync(join(dir, "products.json"), "utf8"));

  // Unique category slugs (the store has "Flowers" nested under "Flowers").
  const usedCatSlugs = new Set<string>();
  const categories: Category[] = rawCats.map((c) => {
    let slug = slugify(c.name) || `cat-${c.id}`;
    while (usedCatSlugs.has(slug)) slug = `${slug}-${c.id}`;
    usedCatSlugs.add(slug);
    return {
      id: c.id,
      name: c.name,
      slug,
      parentId: c.parentId ?? null,
      productCount: c.productCount ?? 0,
    };
  });

  const usedProdSlugs = new Set<string>();
  const products: Product[] = rawProds.map((p) => {
    let slug = slugify(p.name) || `product-${p.id}`;
    while (usedProdSlugs.has(slug)) slug = `${slug}-${p.id}`;
    usedProdSlugs.add(slug);
    const description = p.description ?? "";
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      slug,
      priceCents: Math.round((p.price ?? 0) * 100),
      description,
      imageUrl: p.imageUrl ?? null,
      categoryIds: p.categoryIds ?? [],
      enabled: p.enabled ?? true,
      inStock: p.unlimited ? true : (p.quantity ?? 0) > 0 || p.inStock === true,
      daysToMaturity: parseMaturity(`${p.name} ${description}`),
      organic: /\borganic\b/i.test(`${p.name} ${description}`),
    };
  });

  cache = { categories, products };
  return cache;
}

// ---- maturity buckets (bucketed, not a slider — mobile-friendly per research) ----

export const MATURITY_BUCKETS: { key: MaturityBucket; label: string; test: (d: number) => boolean }[] = [
  { key: "early", label: "Early (under 65 days)", test: (d) => d < 65 },
  { key: "mid", label: "Mid (65–84 days)", test: (d) => d >= 65 && d < 85 },
  { key: "late", label: "Late (85+ days)", test: (d) => d >= 85 },
];

function maturityBucket(d: number | null): MaturityBucket | null {
  if (d == null) return null;
  return MATURITY_BUCKETS.find((b) => b.test(d))?.key ?? null;
}

// ---- public API -----------------------------------------------------------

export function getCategories(): Category[] {
  return load().categories;
}

export function getCategoryTree(): { parent: Category; children: Category[] }[] {
  const cats = load().categories;
  return cats
    .filter((c) => c.parentId == null)
    .map((parent) => ({
      parent,
      children: cats.filter((c) => c.parentId === parent.id),
    }));
}

export function getCategoryBySlug(slug: string): Category | undefined {
  return load().categories.find((c) => c.slug === slug);
}

/** Featured crop tiles for the homepage — biggest categories first. */
export function getFeaturedCategories(limit = 8): Category[] {
  return load()
    .categories.filter((c) => c.parentId == null && c.productCount > 0)
    .sort((a, b) => b.productCount - a.productCount)
    .slice(0, limit);
}

export function getProductBySlug(slug: string): Product | undefined {
  return load().products.find((p) => p.slug === slug && p.enabled);
}

export function getProductsInCategory(categoryId: number, query: ProductQuery = {}): Product[] {
  let items = load().products.filter((p) => p.enabled && p.categoryIds.includes(categoryId));

  if (query.organic) items = items.filter((p) => p.organic);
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
      return items.sort(
        (a, b) => (a.daysToMaturity ?? 9999) - (b.daysToMaturity ?? 9999),
      );
    default:
      return items.sort((a, b) => Number(b.inStock) - Number(a.inStock));
  }
}

/** Facet counts for a category, computed from its products. */
export function getCategoryFacets(categoryId: number) {
  const items = load().products.filter((p) => p.enabled && p.categoryIds.includes(categoryId));
  // Return only serializable fields — this crosses into a client component.
  const maturity = MATURITY_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    count: items.filter((p) => maturityBucket(p.daysToMaturity) === b.key).length,
  }));
  return {
    total: items.length,
    organicCount: items.filter((p) => p.organic).length,
    maturity,
  };
}

/** A merchandising rail for the homepage — in-stock varieties, stable order. */
export function getFeaturedProducts(limit = 8): Product[] {
  return load()
    .products.filter((p) => p.enabled && p.inStock && p.imageUrl)
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, limit);
}

export function searchProducts(q: string, limit = 12): Product[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  return load()
    .products.filter(
      (p) => p.enabled && (p.name.toLowerCase().includes(needle) || p.sku.toLowerCase().includes(needle)),
    )
    .slice(0, limit);
}
