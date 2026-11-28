import { db, sql } from "@wayland/db";

/** Known suppliers — extend as you add wholesalers. */
export const SUPPLIERS = ["Seed Savers", "High Mowing", "True Leaf", "Wayland Chiles"];

/** Friendly supplier/source names for known SKU prefixes (your #13). */
const SOURCE_NAMES: Record<string, string> = {
  SS: "Seed Savers",
  HM: "High Mowing",
  WC: "Wayland Chiles",
  WCJ: "Wayland Chiles",
  TL: "True Leaf",
  COLL: "Collection",
  POW: "Value-add",
};

export function skuSource(sku: string): { code: string; name: string } {
  const code = (sku.split(".")[0] ?? "").toUpperCase().replace(/[^A-Z]/g, "") || "—";
  return { code, name: SOURCE_NAMES[code] ?? code };
}

export type AdminProduct = {
  id: string;
  name: string;
  sku: string;
  slug: string;
  enabled: boolean;
  priceCents: number;
  image: string | null;
  units: number;
  revenueCents: number;
  source: string;
  sourceCode: string;
};

/** All products with lifetime sales (from imported orders) + derived source. */
export async function getAdminProducts(): Promise<AdminProduct[]> {
  const rows = (await db.execute(sql`
    select p.id, p.name, p.sku, p.slug, p.enabled, p.supplier,
           coalesce(p.price_from_cents, 0)::int as price,
           coalesce(s.units, 0)::int as units,
           coalesce(s.rev, 0)::int as rev,
           (select pi.url from product_images pi where pi.product_id = p.id order by pi.position limit 1) as image
    from products p
    left join (
      select product_id, sum(quantity) as units, sum(quantity * unit_price_cents) as rev
      from order_items where product_id is not null group by product_id
    ) s on s.product_id = p.id
    order by s.rev desc nulls last, p.name
  `)) as unknown as {
    id: string;
    name: string;
    sku: string;
    slug: string;
    enabled: boolean;
    supplier: string | null;
    price: number;
    units: number;
    rev: number;
    image: string | null;
  }[];

  return rows.map((r) => {
    const src = skuSource(r.sku);
    return {
      id: r.id,
      name: r.name,
      sku: r.sku,
      slug: r.slug,
      enabled: r.enabled,
      priceCents: r.price,
      image: r.image,
      units: r.units,
      revenueCents: r.rev,
      source: r.supplier ?? src.name, // stored supplier, falling back to legacy SKU prefix
      sourceCode: src.code,
    };
  });
}
