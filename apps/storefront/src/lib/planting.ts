import { cache } from "react";
import { db, sql } from "@wayland/db";
import { resolveCropGuide, type CropGuide } from "./crop-guides";
import { canonicalCropName, cropPrefix } from "./naming";
import { speciesOf } from "./sourcing-math";
import { isBelowStandard } from "./seed-labeling";

/**
 * Data for the per-variety planting page (the QR target on seed-packet labels)
 * and for the label studio. Planting guidance layers the product's own specs on
 * top of crop-level guidance so every variety we sell has real sowing info.
 */

export type PlantingInfo = {
  slug: string;
  sku: string;
  name: string;
  canonicalName: string;
  latinName: string | null;
  organic: boolean;
  daysToMaturity: number | null;
  sun: string | null;
  spacingInches: number | null;
  plantingDepthInches: string | null;
  germinationDays: string | null;
  hardinessZones: string | null;
  shortDescription: string | null;
  cropName: string;
  guide: CropGuide | undefined;
};

type Row = {
  name: string; slug: string; sku: string; latin_name: string | null; organic: boolean;
  days_to_maturity: number | null; sun: string | null; spacing_inches: number | null;
  planting_depth_inches: string | null; germination_days: string | null; hardiness_zones: string | null;
  short_description: string | null; cat_slugs: string[]; cat_names: string[];
};

/** Pick the category that carries a known crop prefix, else the first one. */
function primaryCategory(names: string[]): string | null {
  return names.find((n) => cropPrefix(n) && cropPrefix(n) !== n.replace(/s$/i, "")) ?? names.find((n) => cropPrefix(n)) ?? names[0] ?? null;
}

const titleize = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

// cache(): the plant page resolves the slug in both generateMetadata and the body.
export const getPlantingInfo = cache(async (slug: string): Promise<PlantingInfo | null> => {
  const rows = (await db.execute(sql`
    select p.name, p.slug, p.sku, p.latin_name, p.organic,
      p.days_to_maturity, p.sun::text sun, p.spacing_inches, p.planting_depth_inches,
      p.germination_days, p.hardiness_zones, p.short_description,
      coalesce(array_agg(distinct c.slug) filter (where c.slug is not null), '{}') cat_slugs,
      coalesce(array_agg(distinct c.name) filter (where c.name is not null), '{}') cat_names
    from products p
    left join product_categories pc on pc.product_id = p.id
    left join categories c on c.id = pc.category_id
    where p.slug = ${slug} and p.enabled = true
    group by p.id`)) as unknown as Row[];
  const r = rows[0];
  if (!r) return null;

  const guide = resolveCropGuide([...(r.cat_slugs ?? []), ...(r.cat_names ?? [])]);
  const primary = primaryCategory(r.cat_names ?? []);
  return {
    slug: r.slug, sku: r.sku, name: r.name,
    canonicalName: canonicalCropName(r.name, primary),
    latinName: r.latin_name, organic: r.organic,
    daysToMaturity: r.days_to_maturity,
    sun: r.sun ? titleize(r.sun) : null,
    spacingInches: r.spacing_inches,
    plantingDepthInches: r.planting_depth_inches,
    germinationDays: r.germination_days,
    hardinessZones: r.hardiness_zones,
    shortDescription: r.short_description,
    cropName: guide?.crop ?? primary ?? "this variety",
    guide,
  };
});

export type LabelProduct = {
  slug: string;
  sku: string;
  name: string;
  canonicalName: string;
  organic: boolean;
  // "seeds" = labeled by seed count; "weight" = a food/consumable (honey, chile powder)
  // labeled by net weight in oz/g, not seeds, and without the planting QR or seed-act block.
  measure: "seeds" | "weight";
  seedCount: number | null;
  // From the most recent seed lot. On <=1 lb standard-meeting veg packets these are
  // optional and omitted from the label; they print only when belowStandard or overPound.
  germPct: number | null;
  germDate: string | null; // "MM/YYYY"
  lot: string | null;
  belowStandard: boolean; // lot germ below the federal standard for its crop
  overPound: boolean; // sold in a unit over 1 lb (full germ/lot labeling applies)
};

/** Every sellable variety, as options for the label studio. */
export async function getLabelProducts(): Promise<LabelProduct[]> {
  const rows = (await db.execute(sql`
    select p.name, p.slug, p.sku, p.organic,
      (select max(seed_count) from variants v where v.product_id = p.id) seed_count,
      (select s.germination_pct from seed_lots s where s.product_id = p.id and s.germination_pct is not null order by s.received_at desc limit 1) germ_pct,
      (select to_char(s.germ_test_date, 'MM/YYYY') from seed_lots s where s.product_id = p.id and s.germ_test_date is not null order by s.received_at desc limit 1) germ_date,
      (select s.lot_code from seed_lots s where s.product_id = p.id and s.lot_code is not null order by s.received_at desc limit 1) lot_code,
      (exists (select 1 from variants v where v.product_id = p.id and v.name ~* '(^|[^a-z])(lb|pound)')) over_pound,
      coalesce(array_agg(distinct c.name) filter (where c.name is not null), '{}') cat_names
    from products p
    left join product_categories pc on pc.product_id = p.id
    left join categories c on c.id = pc.category_id
    where p.enabled = true and p.kind = 'seed'
    group by p.id
    order by p.name`)) as unknown as {
      name: string; slug: string; sku: string; organic: boolean; seed_count: number | null;
      germ_pct: number | null; germ_date: string | null; lot_code: string | null; over_pound: boolean; cat_names: string[];
    }[];
  return rows.map((r) => {
    const germPct = r.germ_pct != null ? Number(r.germ_pct) : null;
    // Honey (category) and chile powders (POW. SKU) are sold by net weight, not seed count.
    const measure: "seeds" | "weight" =
      (r.cat_names ?? []).includes("Honey") || r.sku.startsWith("POW.") ? "weight" : "seeds";
    return {
      slug: r.slug, sku: r.sku, name: r.name, organic: r.organic,
      measure,
      seedCount: r.seed_count != null ? Number(r.seed_count) : null,
      germPct,
      germDate: r.germ_date ?? null,
      lot: r.lot_code ?? null,
      belowStandard: isBelowStandard(speciesOf(r.name), germPct),
      overPound: !!r.over_pound,
      canonicalName: canonicalCropName(r.name, primaryCategory(r.cat_names ?? [])),
    };
  });
}
