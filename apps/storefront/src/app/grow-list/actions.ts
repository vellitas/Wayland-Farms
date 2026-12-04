"use server";

import { db, sql } from "@wayland/db";
import { resolveCropGuide } from "@/lib/crop-guides";

export type GrowPlan = {
  productId: string;
  crop: string;
  startIndoors: string | null;
  sun: string | null;
  daysToMaturity: number | null;
};

/** Planting info for saved varieties, resolved to crop-level guidance for the planner. */
export async function getGrowPlanner(ids: string[]): Promise<GrowPlan[]> {
  if (!ids.length) return [];
  const rows = (await db.execute(sql`
    select p.id, p.days_to_maturity dtm,
      coalesce(array_agg(distinct c.slug) filter (where c.slug is not null), '{}') slugs,
      coalesce(array_agg(distinct c.name) filter (where c.name is not null), '{}') names
    from products p
    left join product_categories pc on pc.product_id = p.id
    left join categories c on c.id = pc.category_id
    where p.id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
    group by p.id`)) as unknown as { id: string; dtm: number | null; slugs: string[]; names: string[] }[];
  return rows.map((r) => {
    const g = resolveCropGuide([...(r.slugs ?? []), ...(r.names ?? [])]);
    return { productId: r.id, crop: g?.crop ?? "Other", startIndoors: g?.startIndoors ?? null, sun: g?.sun ?? null, daysToMaturity: r.dtm };
  });
}
