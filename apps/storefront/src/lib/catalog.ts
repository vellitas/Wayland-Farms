/**
 * Catalog data source, backed by Supabase (Postgres) via Drizzle.
 *
 * The exported function signatures are the contract the pages depend on; the
 * backing store lives entirely behind them. (Previously read the Ecwid snapshot
 * JSON; now queries the database the catalog was migrated into.)
 */
import { and, asc, db, eq, ilike, or, schema, sql } from "@wayland/db";
import type { Category, HeatInfo, HeatLevel, MaturityBucket, NavGroup, Product, ProductQuery } from "./types";
import { HEAT_LEVELS } from "./types";
import { toParcelOunces } from "./shipping";

const { products, categories, productCategories } = schema;

// ---- row → domain mapping -------------------------------------------------

type ProductRow = typeof products.$inferSelect & {
  images?: { url: string; position: number }[];
  variants?: { stock: number; priceCents: number; seedCount?: number | null }[];
  categories?: { categoryId: string }[];
};

function toProduct(p: ProductRow): Product {
  const image = (p.images ?? []).slice().sort((a, b) => a.position - b.position)[0]?.url ?? null;
  const inStock = (p.variants ?? []).some((v) => v.stock > 0);
  const priceCents = p.priceFromCents ?? p.variants?.[0]?.priceCents ?? 0;
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    slug: p.slug,
    priceCents,
    description: p.description ?? "",
    imageUrl: image,
    categoryIds: (p.categories ?? []).map((c) => c.categoryId),
    enabled: p.enabled,
    inStock,
    daysToMaturity: p.daysToMaturity ?? null,
    seedCount: p.variants?.[0]?.seedCount ?? null,
    organic: p.organic,
    heat: toHeat(p.attributes),
    seoTitle: p.seoTitle ?? null,
    seoDescription: p.seoDescription ?? null,
  };
}

function toHeat(attrs: ProductRow["attributes"]): HeatInfo | null {
  const level = attrs && typeof attrs.heatLevel === "string" ? (attrs.heatLevel as HeatLevel) : null;
  if (!level) return null;
  return { level, shuLow: Number(attrs!.shuLow) || 0, shuHigh: Number(attrs!.shuHigh) || 0 };
}

const withRelations = {
  images: { columns: { url: true, position: true } },
  variants: { columns: { stock: true, priceCents: true, seedCount: true } },
  categories: { columns: { categoryId: true } },
} as const;

// ---- maturity buckets (bucketed, not a slider, mobile-friendly per research) ----

export const MATURITY_BUCKETS: { key: MaturityBucket; label: string; test: (d: number) => boolean }[] = [
  { key: "early", label: "Early (under 65 days)", test: (d) => d < 65 },
  { key: "mid", label: "Mid (65–84 days)", test: (d) => d >= 65 && d < 85 },
  { key: "late", label: "Late (85+ days)", test: (d) => d >= 85 },
];

function maturityBucket(d: number | null): MaturityBucket | null {
  if (d == null) return null;
  return MATURITY_BUCKETS.find((b) => b.test(d))?.key ?? null;
}

// ---- categories -----------------------------------------------------------

async function categoryCounts(): Promise<Map<string, number>> {
  const rows = await db
    .select({ categoryId: productCategories.categoryId, n: sql<number>`count(*)::int` })
    .from(productCategories)
    .innerJoin(products, eq(products.id, productCategories.productId))
    .where(eq(products.enabled, true))
    .groupBy(productCategories.categoryId);
  return new Map(rows.map((r) => [r.categoryId, Number(r.n)]));
}

export async function getCategories(): Promise<Category[]> {
  const [rows, counts] = await Promise.all([
    db.query.categories.findMany({ orderBy: asc(categories.position) }),
    categoryCounts(),
  ]);
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    parentId: c.parentId,
    productCount: counts.get(c.id) ?? 0,
  }));
}

export async function getCategoryTree(): Promise<{ parent: Category; children: Category[] }[]> {
  const cats = await getCategories();
  return cats
    .filter((c) => c.parentId == null)
    .map((parent) => ({
      parent,
      children: cats.filter((c) => c.parentId === parent.id),
    }));
}

// Group the top-level categories for the Shop menu, tucking low-traffic ones under
// "More". Unknown crops default to Vegetables.
const NAV_CHILES = new Set(["chile", "chiles", "pepper", "peppers"]);
const NAV_HERBS = new Set(["herbs", "herb", "fennel"]);
const NAV_FLOWERS = new Set(["flowers", "flower", "sunflowers", "prairie"]);
const NAV_MISC = new Set(["honey", "other", "garden-collection"]);

export async function getNavGroups(): Promise<NavGroup[]> {
  const cats = (await getCategories())
    .filter((c) => c.parentId == null && c.productCount > 0)
    .map((c) => ({ name: c.name, slug: c.slug }));
  const buckets: Record<string, { name: string; slug: string }[]> = { chiles: [], vegetables: [], herbs: [], flowers: [], more: [] };
  for (const c of cats) {
    const k = c.slug.toLowerCase();
    if (NAV_CHILES.has(k)) buckets.chiles!.push(c);
    else if (NAV_HERBS.has(k)) buckets.herbs!.push(c);
    else if (NAV_FLOWERS.has(k)) buckets.flowers!.push(c);
    else if (NAV_MISC.has(k)) buckets.more!.push(c);
    else buckets.vegetables!.push(c);
  }
  const order: [string, string][] = [["chiles", "Chiles & Peppers"], ["vegetables", "Vegetables"], ["herbs", "Herbs"], ["flowers", "Flowers"], ["more", "More"]];
  return order
    .map(([key, title]) => ({ title, items: buckets[key]!.sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length > 0);
}

export async function getCategoryBySlug(slug: string): Promise<Category | undefined> {
  const c = await db.query.categories.findFirst({ where: eq(categories.slug, slug) });
  if (!c) return undefined;
  const counts = await categoryCounts();
  return { id: c.id, name: c.name, slug: c.slug, parentId: c.parentId, productCount: counts.get(c.id) ?? 0 };
}

/** Featured crop tiles for the homepage, biggest top-level categories first. */
export async function getFeaturedCategories(limit = 8): Promise<Category[]> {
  const cats = await getCategories();
  return cats
    .filter((c) => c.parentId == null && c.productCount > 0)
    .sort((a, b) => b.productCount - a.productCount)
    .slice(0, limit);
}

/** A handful of strong chile/tomato product photos for the rotating home hero. */
export async function getHeroImages(limit = 5): Promise<string[]> {
  const res = (await db.execute(sql`
    select distinct on (p.id) pi.url
    from products p
    join product_categories pc on pc.product_id = p.id
    join categories c on c.id = pc.category_id
    join product_images pi on pi.product_id = p.id
    where p.enabled and p.kind = 'seed' and c.name in ('Chile', 'Tomato')
      and p.featured
    order by p.id, pi.position
    limit ${limit}`)) as unknown as { url: string }[];
  // Fall back to any in-stock chile/tomato photo if too few are flagged featured.
  if (res.length >= 3) return res.map((r) => r.url);
  const more = (await db.execute(sql`
    select distinct on (p.id) pi.url
    from products p
    join product_categories pc on pc.product_id = p.id
    join categories c on c.id = pc.category_id
    join product_images pi on pi.product_id = p.id
    join variants v on v.product_id = p.id
    where p.enabled and p.kind = 'seed' and c.name in ('Chile', 'Tomato') and v.stock > 0
    order by p.id, pi.position
    limit ${limit}`)) as unknown as { url: string }[];
  return more.map((r) => r.url);
}

/** Featured categories each with a representative product photo for image tiles. */
export async function getFeaturedCategoryTiles(
  limit = 6,
): Promise<{ category: Category; imageUrl: string | null }[]> {
  const cats = await getFeaturedCategories(limit);
  return Promise.all(
    cats.map(async (category) => {
      const res = await db.execute(sql`
        select pi.url
        from product_categories pc
        join products p on p.id = pc.product_id and p.enabled
        join product_images pi on pi.product_id = p.id
        where pc.category_id = ${category.id}
        order by pi.position
        limit 1`);
      const row = (res as unknown as { url: string }[])[0];
      return { category, imageUrl: row?.url ?? null };
    }),
  );
}

// ---- products -------------------------------------------------------------

export async function getProductBySlug(slug: string): Promise<Product | undefined> {
  const p = await db.query.products.findFirst({
    where: and(eq(products.slug, slug), eq(products.enabled, true)),
    with: withRelations,
  });
  return p ? toProduct(p as ProductRow) : undefined;
}

/** Component varieties of a bundle product (empty if it isn't a bundle). */
export async function getBundleComponents(productId: string): Promise<{ name: string; slug: string }[]> {
  const rows = (await db.execute(sql`
    select cp.name, cp.slug
    from bundle_components bc
    join products cp on cp.id = bc.component_product_id
    where bc.bundle_product_id = ${productId}
    order by bc.position`)) as unknown as { name: string; slug: string }[];
  return rows.map((r) => ({ name: r.name, slug: r.slug }));
}

export async function getProductsInCategory(
  categoryId: string,
  query: ProductQuery = {},
): Promise<Product[]> {
  const links = await db.query.productCategories.findMany({
    where: eq(productCategories.categoryId, categoryId),
    with: { product: { with: withRelations } },
  });
  let items = links
    .map((l) => l.product)
    .filter((p): p is NonNullable<typeof p> => !!p && p.enabled)
    .map((p) => toProduct(p as ProductRow));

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

/** Facet counts for a category, computed from its products. */
export async function getCategoryFacets(categoryId: string) {
  const items = await getProductsInCategory(categoryId);
  // Only serializable fields, this crosses into a client component.
  const maturity = MATURITY_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    count: items.filter((p) => maturityBucket(p.daysToMaturity) === b.key).length,
  }));
  const heat = HEAT_LEVELS.map((h) => ({
    key: h.key,
    label: h.label,
    count: items.filter((p) => p.heat?.level === h.key).length,
  })).filter((h) => h.count > 0);
  return {
    total: items.length,
    organicCount: items.filter((p) => p.organic).length,
    maturity,
    heat,
  };
}

/** A merchandising rail for the homepage, in-stock varieties with imagery. */
export async function getFeaturedProducts(limit = 8): Promise<Product[]> {
  const rows = await db.query.products.findMany({
    where: eq(products.enabled, true),
    with: withRelations,
    orderBy: asc(products.name),
    limit: 120,
  });
  return rows
    .map((p) => toProduct(p as ProductRow))
    .filter((p) => p.inStock && p.imageUrl)
    .slice(0, limit);
}

/**
 * Curated "Year of the Hot Pepper 2026" collection, our chiles, surfaced
 * best-sellers-first (and in-stock first) so the marquee varieties lead.
 * Editorial grouping, not a taxonomy category.
 */
export async function getHotPepperCollection(limit = 24): Promise<Product[]> {
  const cat = await db.query.categories.findFirst({ where: eq(categories.slug, "chile") });
  if (!cat) return [];
  const [links, salesRows] = await Promise.all([
    db.query.productCategories.findMany({
      where: eq(productCategories.categoryId, cat.id),
      with: { product: { with: withRelations } },
    }),
    db.execute(sql`select product_id, sum(quantity)::int units from order_items group by product_id`),
  ]);
  const sales = new Map(
    (salesRows as unknown as { product_id: string; units: number }[]).map((r) => [r.product_id, Number(r.units)]),
  );
  const items = links
    .map((l) => l.product)
    .filter((p): p is NonNullable<typeof p> => !!p && p.enabled)
    .map((p) => toProduct(p as ProductRow))
    .filter((p) => p.imageUrl);

  // Proven winners first (validated by Amazon + website sales), in this order,
  // then by website lifetime units. In-stock always leads.
  const WINNERS = [
    "peter pepper", "guajillo", "carolina reaper", "chiltepin", "bird chile",
    "jimmy nardello", "apocalypse scorpion", "black hungarian", "fatalii",
    "aji dulce", "trinidad scorpion",
  ];
  const winnerRank = (name: string) => {
    const n = name.toLowerCase();
    const i = WINNERS.findIndex((w) => n.includes(w));
    return i === -1 ? WINNERS.length : i;
  };
  items.sort((a, b) => {
    if (a.inStock !== b.inStock) return Number(b.inStock) - Number(a.inStock);
    const ra = winnerRank(a.name);
    const rb = winnerRank(b.name);
    if (ra !== rb) return ra - rb;
    const sa = sales.get(a.id) ?? 0;
    const sb = sales.get(b.id) ?? 0;
    if (sa !== sb) return sb - sa;
    return a.name.localeCompare(b.name);
  });
  return items.slice(0, limit);
}

export type FeedProduct = {
  sku: string;
  name: string;
  slug: string;
  priceCents: number;
  description: string;
  imageUrl: string | null;
  inStock: boolean;
  categoryName?: string;
  shippingWeightOz: number; // packaged weight (seed + mailer) for carrier rates
};

/** Enabled products shaped for the Google Shopping feed. */
export async function getFeedProducts(): Promise<FeedProduct[]> {
  const [rows, cats] = await Promise.all([
    db.query.products.findMany({
      where: eq(products.enabled, true),
      with: {
        images: { columns: { url: true, position: true } },
        variants: { columns: { stock: true, priceCents: true, weightGrams: true } },
        categories: { columns: { categoryId: true } },
      },
    }),
    getCategories(),
  ]);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  return rows.map((row) => {
    const p = toProduct(row as ProductRow);
    const categoryName = p.categoryIds.map((id) => catName.get(id)).find(Boolean) ?? undefined;
    // Packaged shipping weight: seed content + mailer, in ounces. Falls back to a
    // typical seed-packet weight if a variant is missing data.
    const grams = (row.variants?.[0] as { weightGrams?: number } | undefined)?.weightGrams ?? 0;
    const shippingWeightOz = Math.max(0.3, toParcelOunces(grams > 0 ? grams : 10));
    return {
      sku: p.sku,
      name: p.name,
      slug: p.slug,
      priceCents: p.priceCents,
      description: p.description,
      imageUrl: p.imageUrl,
      inStock: p.inStock,
      categoryName,
      shippingWeightOz,
    };
  });
}

/** Lightweight list for the sitemap, enabled product slugs + last-modified. */
export async function getAllProductSlugs(): Promise<{ slug: string; updatedAt: Date }[]> {
  const rows = await db.query.products.findMany({
    where: eq(products.enabled, true),
    columns: { slug: true, updatedAt: true },
  });
  return rows.map((r) => ({ slug: r.slug, updatedAt: r.updatedAt }));
}

export async function searchProducts(q: string, limit = 24): Promise<Product[]> {
  const needle = q.trim();
  if (!needle) return [];
  const rows = await db.query.products.findMany({
    where: and(
      eq(products.enabled, true),
      or(ilike(products.name, `%${needle}%`), ilike(products.sku, `%${needle}%`)),
    ),
    with: withRelations,
    limit,
  });
  return rows.map((p) => toProduct(p as ProductRow));
}
