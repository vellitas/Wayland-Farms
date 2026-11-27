/**
 * Load the newest Ecwid snapshot (from `pnpm ecwid:export`) into Neon.
 *
 *   pnpm ecwid:import
 *
 * Idempotent: upserts on ecwid_id, so re-running re-syncs. Order of operations
 * respects FKs: categories → products → variants/images → productCategories.
 *
 * NOTE: Ecwid stashes seed facets (days-to-maturity, disease resistance, etc.)
 * in the product `attributes[]` array under store-defined names. Those names are
 * store-specific, so the attribute→column mapping in `mapSeedFacets()` is
 * finalized once we see YOUR real snapshot. Everything else is standard Ecwid.
 */
import { exportDir as ROOT } from "./env"; // must be first — loads .env before db client init
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { db, schema } from "../src/index";
import { sql } from "drizzle-orm";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const cents = (dollars: number | undefined | null) =>
  dollars == null ? null : Math.round(dollars * 100);

async function latestSnapshot(): Promise<string> {
  const dirs = (await readdir(ROOT, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const latest = dirs.at(-1);
  if (!latest) throw new Error(`No snapshot in ${ROOT}. Run \`pnpm ecwid:export\` first.`);
  return join(ROOT, latest);
}

const read = async <T>(dir: string, name: string): Promise<T> =>
  JSON.parse(await readFile(join(dir, `${name}.json`), "utf8")) as T;

/**
 * Wayland's Ecwid store has NO structured seed facets — the only attribute is a
 * "BRAND" tag. The real data (days-to-maturity, organic, etc.) is prose inside
 * the description. So we parse what we can cheaply here; richer extraction
 * (disease resistance, sun, spacing) is a later enrichment pass (Phase 3).
 */
function extractFacets(name: string, description: string | undefined) {
  const text = `${name} ${(description ?? "").replace(/<[^>]+>/g, " ")}`;
  // "100 days", "85-90 days", "days to maturity: 75"
  const dtm = text.match(/(\d{2,3})\s*(?:-\s*\d{2,3}\s*)?days/i);
  return {
    daysToMaturity: dtm?.[1] ? parseInt(dtm[1], 10) : null,
    organic: /\borganic\b/i.test(text) || undefined,
  };
}

type EcwidCategory = { id: number; parentId?: number; name: string; description?: string; enabled?: boolean; orderBy?: number; imageUrl?: string };
type EcwidImage = { imageUrl?: string; url?: string; alt?: string; orderBy?: number };
type EcwidCombination = { id: number; sku?: string; quantity?: number; price?: number; weight?: number; options?: Array<{ name: string; value: string }> };
type EcwidProduct = {
  id: number; sku: string; name: string; price?: number; compareToPrice?: number;
  enabled?: boolean; description?: string; categoryIds?: number[];
  quantity?: number; weight?: number; seoTitle?: string; seoDescription?: string;
  galleryImages?: EcwidImage[]; imageUrl?: string; originalImageUrl?: string;
  combinations?: EcwidCombination[]; attributes?: Array<{ name: string; value: string }>;
};

async function main() {
  const dir = await latestSnapshot();
  console.log(`Importing from ${dir}\n`);

  // 1) Categories — upsert without parent first, then wire parents (handles any order).
  const cats = await read<EcwidCategory[]>(dir, "categories");
  const catIdMap = new Map<number, string>();
  const catSlugs = new Set<string>();
  for (const c of cats) {
    // Deterministic unique slug (store nests "Flowers" under "Flowers").
    let slug = slugify(c.name) || `cat-${c.id}`;
    while (catSlugs.has(slug)) slug = `${slug}-${c.id}`;
    catSlugs.add(slug);
    const [row] = await db
      .insert(schema.categories)
      .values({
        ecwidId: c.id,
        name: c.name,
        slug,
        description: c.description ?? null,
        imageUrl: c.imageUrl ?? null,
        position: c.orderBy ?? 0,
        enabled: c.enabled ?? true,
      })
      .onConflictDoUpdate({
        target: schema.categories.ecwidId,
        set: { name: c.name, description: c.description ?? null, enabled: c.enabled ?? true },
      })
      .returning({ id: schema.categories.id });
    if (row) catIdMap.set(c.id, row.id);
  }
  for (const c of cats) {
    if (c.parentId && catIdMap.has(c.parentId)) {
      await db
        .update(schema.categories)
        .set({ parentId: catIdMap.get(c.parentId)! })
        .where(sql`${schema.categories.ecwidId} = ${c.id}`);
    }
  }
  console.log(`  ✓ categories: ${cats.length}`);

  // 2) Products + variants + images + category links.
  const prods = await read<EcwidProduct[]>(dir, "products");
  const prodSlugs = new Set<string>();
  let variantCount = 0;
  for (const p of prods) {
    const facets = extractFacets(p.name, p.description);
    let slug = slugify(p.name) || `product-${p.id}`;
    while (prodSlugs.has(slug)) slug = `${slug}-${p.id}`;
    prodSlugs.add(slug);
    const [prod] = await db
      .insert(schema.products)
      .values({
        ecwidId: p.id,
        sku: p.sku || `ecwid-${p.id}`,
        name: p.name,
        slug,
        description: p.description ?? null,
        enabled: p.enabled ?? true,
        priceFromCents: cents(p.price),
        compareAtPriceCents: cents(p.compareToPrice),
        seoTitle: p.seoTitle ?? null,
        seoDescription: p.seoDescription ?? null,
        daysToMaturity: facets.daysToMaturity ?? null,
        organic: facets.organic ?? false,
      })
      .onConflictDoUpdate({
        target: schema.products.ecwidId,
        set: { name: p.name, description: p.description ?? null, priceFromCents: cents(p.price) },
      })
      .returning({ id: schema.products.id });
    if (!prod) continue;

    // Category links
    for (const cid of p.categoryIds ?? []) {
      const localCat = catIdMap.get(cid);
      if (localCat) {
        await db
          .insert(schema.productCategories)
          .values({ productId: prod.id, categoryId: localCat })
          .onConflictDoNothing();
      }
    }

    // Images
    const images = p.galleryImages?.length
      ? p.galleryImages
      : p.imageUrl
        ? [{ imageUrl: p.imageUrl }]
        : [];
    for (const [i, img] of images.entries()) {
      const url = img.imageUrl ?? img.url;
      if (!url) continue;
      await db
        .insert(schema.productImages)
        .values({ productId: prod.id, url, originalUrl: url, alt: img.alt ?? p.name, position: i })
        .onConflictDoNothing();
    }

    // Variants — Ecwid "combinations"; fall back to a single default variant.
    const combos = p.combinations ?? [];
    if (combos.length === 0) {
      await db
        .insert(schema.variants)
        .values({
          productId: prod.id,
          sku: p.sku || `ecwid-${p.id}`,
          name: "Default",
          priceCents: cents(p.price) ?? 0,
          stock: p.quantity ?? 0,
          weightGrams: p.weight ? Math.round(p.weight * 1000) : null,
        })
        .onConflictDoNothing();
      variantCount++;
    } else {
      for (const [i, c] of combos.entries()) {
        const name = c.options?.map((o) => o.value).join(" · ") || `Option ${i + 1}`;
        await db
          .insert(schema.variants)
          .values({
            ecwidId: c.id,
            productId: prod.id,
            sku: c.sku || `ecwid-${p.id}-${c.id}`,
            name,
            priceCents: cents(c.price) ?? cents(p.price) ?? 0,
            stock: c.quantity ?? 0,
            weightGrams: c.weight ? Math.round(c.weight * 1000) : null,
            position: i,
          })
          .onConflictDoNothing();
        variantCount++;
      }
    }
  }
  console.log(`  ✓ products: ${prods.length}  variants: ${variantCount}`);

  console.log("\nCatalog imported. (Customers + orders migration: enabled after we verify the snapshot shape.)");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\nImport failed:", e.message);
    process.exit(1);
  });
