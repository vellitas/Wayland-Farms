import { db, sql } from "@wayland/db";

export type AdminBundle = {
  id: string;
  name: string;
  enabled: boolean;
  priceCents: number | null;
  costCents: number | null;
  marginPct: number | null;
  components: string[];
  theme: string | null;
};

/** All bundle products (products that have components) for the admin view. */
export async function getAdminBundles(): Promise<AdminBundle[]> {
  const rows = (await db.execute(sql`
    select p.id, p.name, p.enabled, p.short_description theme,
      coalesce(p.price_from_cents, (select min(price_cents) from variants v where v.product_id = p.id)) price,
      (select min(cost_cents) from variants v where v.product_id = p.id) cost,
      array_agg(cp.name order by bc.position) components
    from products p
    join bundle_components bc on bc.bundle_product_id = p.id
    join products cp on cp.id = bc.component_product_id
    group by p.id
    order by p.enabled, p.name`)) as unknown as {
    id: string; name: string; enabled: boolean; theme: string | null; price: number | null; cost: number | null; components: string[];
  }[];
  return rows.map((r) => ({
    id: r.id, name: r.name, enabled: r.enabled, priceCents: r.price, costCents: r.cost,
    marginPct: r.price && r.cost != null && r.price > 0 ? (r.price - r.cost) / r.price : null,
    components: r.components ?? [], theme: r.theme,
  }));
}
