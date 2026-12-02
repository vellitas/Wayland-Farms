import { db, sql } from "@wayland/db";
import { normalizeSeedCount, costPer1000Cents, speciesOf, sameVariety } from "./sourcing-math";

/**
 * Buy-plan optimizer. From restock needs (low/out of stock with real demand or a
 * back-in-stock waitlist), pick the best bulk source per variety (cheapest per
 * 1,000 seeds, untreated, in stock, preferring your preferred vendors), then
 * group the picks into the fewest vendor orders and show which clear free
 * shipping. Propose and approve: this recommends, it does not place orders.
 */

export const LOW_STOCK = 5;
export const MIN_DEMAND = 5; // combined units to be worth restocking
export const MIN_BULK_SEEDS = 500; // below this is a packet, not a restock source

export type BuyItem = {
  productId: string;
  productName: string;
  stock: number;
  demand: number;
  waitlist: number;
  offeringId: string;
  vendorName: string;
  packLabel: string | null;
  seedCount: number | null;
  priceCents: number;
  costPer1000Cents: number | null;
  offeringVariety: string;
  exact: boolean; // false = same-species proxy (confirm the variety before ordering)
};

export type VendorOrder = {
  vendorId: string;
  vendorName: string;
  items: BuyItem[];
  subtotalCents: number;
  freeShipThresholdCents: number | null;
  freeShipMet: boolean;
  gapCents: number; // how much more to reach free shipping (0 if met or no threshold)
};

// Closest same-species bulk offering for a product with no exact match: a one-click
// linking suggestion. Not auto-used for ordering (it may be a different cultivar).
export type SpeciesSuggestion = {
  offeringId: string;
  vendorName: string;
  variety: string;
  packLabel: string | null;
  costPer1000Cents: number | null;
};

export type UnsourcedItem = {
  productId: string;
  productName: string;
  stock: number;
  demand: number;
  suggestion: SpeciesSuggestion | null;
};

export type BuyPlan = {
  orders: VendorOrder[];
  totalCents: number;
  unsourced: UnsourcedItem[];
  candidates: number;
};

export async function getBuyPlan(): Promise<BuyPlan> {
  const candidates = (await db.execute(sql`
    select p.id, p.name,
      coalesce(st.stock, 0)::int stock,
      (coalesce(oi.units, 0) + coalesce(p.amazon_units, 0))::int demand,
      coalesce(wl.n, 0)::int waitlist
    from products p
    join (select product_id, min(stock) stock from variants group by product_id) st on st.product_id = p.id
    left join (select product_id, sum(quantity) units from order_items group by product_id) oi on oi.product_id = p.id
    left join (select product_id, count(*) n from stock_notifications where notified_at is null group by product_id) wl on wl.product_id = p.id
    where p.enabled = true and coalesce(st.stock, 0) <= ${LOW_STOCK}
      and ((coalesce(oi.units, 0) + coalesce(p.amazon_units, 0)) >= ${MIN_DEMAND} or coalesce(wl.n, 0) > 0)
    order by (coalesce(oi.units, 0) + coalesce(p.amazon_units, 0)) desc`)) as unknown as {
    id: string; name: string; stock: number; demand: number; waitlist: number;
  }[];

  if (candidates.length === 0) return { orders: [], totalCents: 0, unsourced: [], candidates: 0 };

  const offerings = (await db.execute(sql`
    select o.id, o.product_id, o.vendor_id, ven.name vendor_name, ven.preference_rank,
      ven.free_ship_threshold_cents, o.variety, o.pack_label, o.seed_count, o.weight_grams, o.seeds_per_gram,
      o.crop, o.price_cents, o.untreated, o.in_stock
    from vendor_offerings o join vendors ven on ven.id = o.vendor_id
    where o.product_id is not null and o.in_stock = true and o.untreated = true`)) as unknown as {
    id: string; product_id: string; vendor_id: string; vendor_name: string; preference_rank: number;
    free_ship_threshold_cents: number | null; variety: string; pack_label: string | null; seed_count: number | null;
    weight_grams: number | null; seeds_per_gram: number | null; crop: string | null; price_cents: number;
    untreated: boolean; in_stock: boolean;
  }[];

  // Index qualifying (bulk) offerings by product.
  const byProduct = new Map<string, typeof offerings>();
  for (const o of offerings) {
    const seeds = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop });
    if (!seeds || seeds < MIN_BULK_SEEDS) continue;
    const arr = byProduct.get(o.product_id);
    if (arr) arr.push(o);
    else byProduct.set(o.product_id, [o]);
  }

  // Cheapest same-species bulk offering (linked or not), for suggesting a source to
  // link when no exact cultivar match exists.
  const bySpecies = new Map<string, SpeciesSuggestion & { cost: number }>();
  const allBulk = (await db.execute(sql`
    select o.id, ven.name vendor_name, o.variety, o.pack_label, o.seed_count, o.weight_grams, o.seeds_per_gram, o.crop, o.price_cents
    from vendor_offerings o join vendors ven on ven.id = o.vendor_id
    where o.in_stock = true and o.untreated = true`)) as unknown as {
    id: string; vendor_name: string; variety: string; pack_label: string | null;
    seed_count: number | null; weight_grams: number | null; seeds_per_gram: number | null; crop: string | null; price_cents: number;
  }[];
  for (const o of allBulk) {
    const seeds = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop });
    if (!seeds || seeds < MIN_BULK_SEEDS) continue;
    const cost = costPer1000Cents(o.price_cents, seeds);
    if (cost == null) continue;
    const sp = speciesOf(o.variety);
    if (!sp) continue;
    const cur = bySpecies.get(sp);
    if (!cur || cost < cur.cost) bySpecies.set(sp, { cost, offeringId: o.id, vendorName: o.vendor_name, variety: o.variety, packLabel: o.pack_label, costPer1000Cents: cost });
  }

  const orders = new Map<string, VendorOrder>();
  const unsourced: BuyPlan["unsourced"] = [];

  for (const c of candidates) {
    const opts = byProduct.get(c.id) ?? [];
    if (opts.length === 0) {
      const sp = speciesOf(c.name);
      const s = sp ? bySpecies.get(sp) : undefined;
      unsourced.push({
        productId: c.id, productName: c.name, stock: c.stock, demand: c.demand,
        suggestion: s ? { offeringId: s.offeringId, vendorName: s.vendorName, variety: s.variety, packLabel: s.packLabel, costPer1000Cents: s.costPer1000Cents } : null,
      });
      continue;
    }
    // Best = lowest cost per 1,000 seeds, tiebreak by vendor preference.
    const scored = opts
      .map((o) => {
        const seeds = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop });
        return { o, seeds, per1000: costPer1000Cents(o.price_cents, seeds) };
      })
      .sort((a, b) => (a.per1000 ?? Infinity) - (b.per1000 ?? Infinity) || a.o.preference_rank - b.o.preference_rank);
    const best = scored[0]!;
    const o = best.o;

    const item: BuyItem = {
      productId: c.id, productName: c.name, stock: c.stock, demand: c.demand, waitlist: c.waitlist,
      offeringId: o.id, vendorName: o.vendor_name, packLabel: o.pack_label, seedCount: best.seeds,
      priceCents: o.price_cents, costPer1000Cents: best.per1000,
      offeringVariety: o.variety, exact: sameVariety(o.variety, c.name),
    };
    const existing = orders.get(o.vendor_id);
    if (existing) { existing.items.push(item); existing.subtotalCents += o.price_cents; }
    else orders.set(o.vendor_id, {
      vendorId: o.vendor_id, vendorName: o.vendor_name, items: [item], subtotalCents: o.price_cents,
      freeShipThresholdCents: o.free_ship_threshold_cents, freeShipMet: false, gapCents: 0,
    });
  }

  const orderList = [...orders.values()].map((v) => {
    const thr = v.freeShipThresholdCents;
    const freeShipMet = thr != null ? v.subtotalCents >= thr : false;
    return { ...v, freeShipMet, gapCents: thr != null && !freeShipMet ? thr - v.subtotalCents : 0 };
  }).sort((a, b) => b.subtotalCents - a.subtotalCents);

  return {
    orders: orderList,
    totalCents: orderList.reduce((s, v) => s + v.subtotalCents, 0),
    unsourced,
    candidates: candidates.length,
  };
}
