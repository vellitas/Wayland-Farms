import { db, sql } from "@wayland/db";
import { normalizeSeedCount, costPer1000Cents } from "./sourcing-math";

/**
 * Bundles are prepackaged products: they carry their OWN physical stock, which the
 * admin builds up by assembling (pull component seed, pack, add bundle units). A
 * bundle sale draws down that packed stock. Components feed COGS/margin and tell us
 * how many more bundles we COULD assemble, but are not consumed at sale time.
 */

export type BundleComponent = { productId: string; name: string; quantity: number; costCents: number | null; stock: number };
export type AdminBundle = {
  id: string;
  name: string;
  slug: string;
  enabled: boolean;
  theme: string | null;
  priceCents: number | null;
  costCents: number;        // sum of component COGS (live)
  marginPct: number | null;
  stock: number;            // packed/prepackaged units on hand
  maxAssemblable: number;   // how many more we could pack from current components
  components: BundleComponent[];
};

export type CatalogItem = { id: string; name: string; cat: string; priceCents: number | null; costCents: number | null };

/** Per-product COGS (recorded cost, else cheapest linked untreated bulk per packet). */
export async function getCostMap(): Promise<Map<string, number>> {
  const prods = (await db.execute(sql`
    select p.id, (select min(cost_cents) from variants v where v.product_id=p.id and cost_cents is not null) cost,
      coalesce((select max(seed_count) from variants v where v.product_id=p.id and seed_count is not null),25) packet_seeds
    from products p where p.kind='seed'`)) as unknown as { id: string; cost: number | null; packet_seeds: number }[];
  const offs = (await db.execute(sql`select product_id, price_cents, seed_count, weight_grams, seeds_per_gram, crop from vendor_offerings where product_id is not null and untreated=true`)) as unknown as
    { product_id: string; price_cents: number; seed_count: number | null; weight_grams: number | null; seeds_per_gram: number | null; crop: string | null }[];
  const per1000 = new Map<string, number>();
  for (const o of offs) { const s = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop }); const c = costPer1000Cents(o.price_cents, s); if (c == null) continue; const cur = per1000.get(o.product_id); if (cur == null || c < cur) per1000.set(o.product_id, c); }
  const m = new Map<string, number>();
  for (const p of prods) { const per = per1000.get(p.id); const bulk = per != null ? Math.round((per / 1000) * p.packet_seeds) : null; const cost = p.cost ?? bulk; if (cost != null) m.set(p.id, cost); }
  return m;
}

/** Component varieties of a bundle product (empty if it isn't a bundle). */
export async function getBundleComponents(productId: string): Promise<{ name: string; slug: string }[]> {
  const rows = (await db.execute(sql`
    select cp.name, cp.slug from bundle_components bc
    join products cp on cp.id = bc.component_product_id
    where bc.bundle_product_id = ${productId} order by bc.position`)) as unknown as { name: string; slug: string }[];
  return rows.map((r) => ({ name: r.name, slug: r.slug }));
}

/** Candidate products to pick as bundle components/heroes, with cost + price. */
export async function getBundleCatalog(): Promise<CatalogItem[]> {
  const cm = await getCostMap();
  const rows = (await db.execute(sql`
    select p.id, p.name,
      coalesce(p.price_from_cents,(select min(price_cents) from variants v where v.product_id=p.id)) price,
      coalesce((select c.name from product_categories pc join categories c on c.id=pc.category_id where pc.product_id=p.id limit 1),'') cat
    from products p
    where p.enabled=true and p.kind='seed' and p.sku not like 'BUNDLE-%'
    order by p.name`)) as unknown as { id: string; name: string; price: number | null; cat: string }[];
  return rows.map((r) => ({ id: r.id, name: r.name, cat: r.cat, priceCents: r.price, costCents: cm.get(r.id) ?? null }));
}

/** All bundle products with live cost/margin, packed stock, and assemble headroom. */
export async function getAdminBundles(): Promise<AdminBundle[]> {
  const cm = await getCostMap();
  const bundles = (await db.execute(sql`
    select p.id, p.name, p.slug, p.enabled, p.short_description theme,
      coalesce(p.price_from_cents,(select min(price_cents) from variants v where v.product_id=p.id)) price,
      coalesce((select sum(stock) from variants v where v.product_id=p.id),0) stock
    from products p where p.sku like 'BUNDLE-%' order by p.enabled, p.name`)) as unknown as
    { id: string; name: string; slug: string; enabled: boolean; theme: string | null; price: number | null; stock: number }[];
  const comps = (await db.execute(sql`
    select bc.bundle_product_id bid, bc.component_product_id cid, bc.quantity q, cp.name,
      coalesce((select sum(stock) from variants v where v.product_id=cp.id),0) stock
    from bundle_components bc join products cp on cp.id=bc.component_product_id order by bc.position`)) as unknown as
    { bid: string; cid: string; q: number; name: string; stock: number }[];
  const byBundle = new Map<string, BundleComponent[]>();
  for (const c of comps) { const arr = byBundle.get(c.bid) ?? []; arr.push({ productId: c.cid, name: c.name, quantity: c.q, costCents: cm.get(c.cid) ?? null, stock: Number(c.stock) }); byBundle.set(c.bid, arr); }

  return bundles.map((b) => {
    const cs = byBundle.get(b.id) ?? [];
    const costCents = cs.reduce((s, c) => s + (c.costCents ?? 0) * c.quantity, 0);
    const maxAssemblable = cs.length ? Math.min(...cs.map((c) => Math.floor(c.stock / Math.max(1, c.quantity)))) : 0;
    return {
      id: b.id, name: b.name, slug: b.slug, enabled: b.enabled, theme: b.theme, priceCents: b.price,
      costCents, marginPct: b.price && b.price > 0 ? (b.price - costCents) / b.price : null,
      stock: Number(b.stock), maxAssemblable, components: cs,
    };
  });
}
