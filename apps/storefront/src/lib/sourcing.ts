import { db, schema, sql, asc } from "@wayland/db";
import { normalizeSeedCount, costPer1000Cents, PACKET_MAX_SEEDS } from "./sourcing-math";
import { normalizeVariety } from "./naming";

/**
 * Sourcing data access. The comparison math lives in sourcing-math.ts (no db
 * import) so it runs on the client too; this module queries vendors and
 * offerings and attaches the normalized cost per 1,000 seeds.
 */

export type OfferingRow = {
  id: string;
  vendorId: string;
  vendorName: string;
  preferenceRank: number;
  productId: string | null;
  productName: string | null;
  variety: string;
  canonicalVariety: string;
  crop: string | null;
  url: string | null;
  packLabel: string | null;
  seedCount: number | null;
  priceCents: number;
  costPer1000Cents: number | null;
  untreated: boolean;
  organic: boolean;
  inStock: boolean;
  isPacket: boolean;
};

export async function getVendors() {
  return db.select().from(schema.vendors).orderBy(asc(schema.vendors.preferenceRank), asc(schema.vendors.name));
}

export type ProposalRow = {
  id: string; vendorName: string; variety: string; packLabel: string | null;
  priceCents: number; inStock: boolean;
  proposedPriceCents: number | null; proposedInStock: boolean | null; checkNote: string;
};

/** Offerings with a pending monthly-refresh proposal (check_note set). */
export async function getOfferingProposals(): Promise<ProposalRow[]> {
  const rows = (await db.execute(sql`
    select o.id, ven.name vendor_name, o.variety, o.pack_label, o.price_cents, o.in_stock,
      o.proposed_price_cents, o.proposed_in_stock, o.check_note
    from vendor_offerings o join vendors ven on ven.id = o.vendor_id
    where o.check_note is not null
    order by (o.proposed_price_cents is not null or o.proposed_in_stock is not null) desc, lower(o.variety)`)) as unknown as {
    id: string; vendor_name: string; variety: string; pack_label: string | null; price_cents: number; in_stock: boolean;
    proposed_price_cents: number | null; proposed_in_stock: boolean | null; check_note: string;
  }[];
  return rows.map((r) => ({
    id: r.id, vendorName: r.vendor_name, variety: r.variety, packLabel: r.pack_label,
    priceCents: r.price_cents, inStock: r.in_stock,
    proposedPriceCents: r.proposed_price_cents, proposedInStock: r.proposed_in_stock, checkNote: r.check_note,
  }));
}

/** Minimal product list for the offering-to-catalog linking typeahead. */
export async function getProductsLite(): Promise<{ id: string; name: string }[]> {
  const rows = (await db.execute(sql`select id, name from products where enabled = true order by name`)) as unknown as { id: string; name: string }[];
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

export async function getOfferings(): Promise<OfferingRow[]> {
  const rows = (await db.execute(sql`
    select o.id, o.vendor_id, ven.name vendor_name, ven.preference_rank,
      o.product_id, p.name product_name, o.variety, o.crop, o.url, o.pack_label,
      o.seed_count, o.weight_grams, o.seeds_per_gram, o.price_cents,
      o.untreated, o.organic, o.in_stock
    from vendor_offerings o
    join vendors ven on ven.id = o.vendor_id
    left join products p on p.id = o.product_id
    order by lower(o.variety), o.price_cents`)) as unknown as {
    id: string; vendor_id: string; vendor_name: string; preference_rank: number;
    product_id: string | null; product_name: string | null; variety: string; crop: string | null;
    url: string | null; pack_label: string | null; seed_count: number | null; weight_grams: number | null;
    seeds_per_gram: number | null; price_cents: number; untreated: boolean; organic: boolean; in_stock: boolean;
  }[];

  return rows.map((r) => {
    const seedCount = normalizeSeedCount({ seedCount: r.seed_count, weightGrams: r.weight_grams, seedsPerGram: r.seeds_per_gram, crop: r.crop });
    return {
      id: r.id,
      vendorId: r.vendor_id,
      vendorName: r.vendor_name,
      preferenceRank: r.preference_rank,
      productId: r.product_id,
      productName: r.product_name,
      variety: r.variety,
      canonicalVariety: normalizeVariety(r.variety, r.crop),
      crop: r.crop,
      url: r.url,
      packLabel: r.pack_label,
      seedCount,
      priceCents: r.price_cents,
      costPer1000Cents: costPer1000Cents(r.price_cents, seedCount),
      untreated: r.untreated,
      organic: r.organic,
      inStock: r.in_stock,
      isPacket: seedCount != null && seedCount <= PACKET_MAX_SEEDS,
    };
  });
}
