import { db, sql } from "@wayland/db";
import { normalizeSeedCount, costPer1000Cents, speciesOf, sameVariety } from "./sourcing-math";
import { getOnOrderProductIds } from "./purchase-orders";

/**
 * Buy-plan optimizer. From restock needs (low/out of stock with real demand or a
 * back-in-stock waitlist), pick the best bulk source per variety (cheapest per
 * 1,000 seeds, untreated, in stock, preferring your preferred vendors), then
 * group the picks into the fewest vendor orders and show which clear free
 * shipping. Propose and approve: this recommends, it does not place orders.
 */

export const LOW_STOCK = 5;
export const MIN_DEMAND = 5; // combined units to be worth restocking
export const MIN_BULK_SEEDS = 250; // species-proxy suggestions should point at a real bulk source
export const MIN_PACK_SEEDS = 10; // smallest offering we'll size against (ignore sub-10-seed novelty packs)
// Restock SIZING. We buy enough seed to refill a modest number of our own PACKETS,
// then pick the pack + quantity that covers that for the lowest total cost, rather
// than the cheapest sack. Target packets scale with demand but are floored and
// capped so a small seller never gets an institutional (25 lb) suggestion.
export const RESTOCK_MIN_PACKETS = 10;
export const RESTOCK_MAX_PACKETS = 50;
export const DEFAULT_PACKET_SEEDS = 25; // when a product has no packet seed count on file
// Buying 10 tiny packets to cover a restock is a repacking chore. Cap the pack
// count, and bias the pick toward fewer packs so a single right-sized pack beats
// a fragmented pile that is only marginally cheaper.
export const MAX_PACKS = 6;
// A mild per-extra-pack nudge toward fewer packs on near-ties. Kept small so it never
// outweighs real cost: the pack cap + "packet-only" deferral handle true fragmentation.
export const HANDLING_PER_PACK_CENTS = 200;
// A season's restock of a home-garden seed line is at most ~1/4-1/2 oz of seed, so
// cap the target so demand never scales us into pound-scale sacks (112k chive seeds).
export const SEEDS_CAP = 2500;
// A pack many times larger than the need, costing real money, is an institutional
// "bulk only" source, not a sensible restock. Flag it for a retail-size source
// instead of auto-ordering a 50 lb sack. Cheap overshoot (e.g. a $63 ounce) is fine.
export const OVERSHOOT_FACTOR = 10;
export const BULK_COST_FLOOR = 10000; // $100

export type BuyItem = {
  productId: string;
  productName: string;
  stock: number;
  demand: number;
  waitlist: number;
  offeringId: string;
  vendorName: string;
  packLabel: string | null;
  seedCount: number | null;   // seeds in ONE pack of the chosen offering
  packsToBuy: number;         // how many of that pack to buy
  packPriceCents: number;     // price of ONE pack
  priceCents: number;         // LINE total = packsToBuy x packPriceCents
  seedsNeeded: number;        // target seeds for this restock
  targetPackets: number;      // packets of ours this restock refills
  costPer1000Cents: number | null;
  offeringVariety: string;
  exact: boolean; // false = same-species proxy (confirm the variety before ordering)
  inStock: boolean; // false = out of stock (most seed vendors ship when back in season)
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

// Restock needs we deliberately do NOT auto-order: F1/hybrids (pricey to buy seed
// for) and varieties whose only untreated source is an institutional bulk sack.
// Surfaced so nothing is silently dropped, but kept out of the order total.
export type DeferredItem = {
  productId: string;
  productName: string;
  stock: number;
  demand: number;
  reason: "f1" | "bulk";
  vendorName: string | null;
  packLabel: string | null;
  priceCents: number | null;
  seedCount: number | null;
};

export type BuyPlan = {
  orders: VendorOrder[];
  totalCents: number;
  unsourced: UnsourcedItem[];
  deferred: DeferredItem[];
  candidates: number;
};

export async function getBuyPlan(): Promise<BuyPlan> {
  const candidates = (await db.execute(sql`
    select p.id, p.name,
      coalesce(st.stock, 0)::int stock,
      (coalesce(oi.units, 0) + coalesce(p.amazon_units, 0))::int demand,
      coalesce(wl.n, 0)::int waitlist,
      coalesce(ps.seeds, ${DEFAULT_PACKET_SEEDS})::int packet_seeds,
      (p.name ~* '(^|[^[:alpha:]])(f1|hybrid)([^[:alpha:]]|$)')::bool f1
    from products p
    join (select product_id, min(stock) stock from variants group by product_id) st on st.product_id = p.id
    left join (select product_id, max(seed_count) seeds from variants where seed_count is not null group by product_id) ps on ps.product_id = p.id
    left join (select product_id, sum(quantity) units from order_items group by product_id) oi on oi.product_id = p.id
    left join (select product_id, count(*) n from stock_notifications where notified_at is null group by product_id) wl on wl.product_id = p.id
    where p.enabled = true and coalesce(st.stock, 0) <= ${LOW_STOCK}
      and ((coalesce(oi.units, 0) + coalesce(p.amazon_units, 0)) >= ${MIN_DEMAND} or coalesce(wl.n, 0) > 0)
    order by (coalesce(oi.units, 0) + coalesce(p.amazon_units, 0)) desc`)) as unknown as {
    id: string; name: string; stock: number; demand: number; waitlist: number; packet_seeds: number; f1: boolean;
  }[];

  // Hold back anything already on order: seed is on the way, so don't tell the owner
  // to buy it again until the purchase order is received (or cancelled).
  const onOrder = await getOnOrderProductIds();
  const active = candidates.filter((c) => !onOrder.has(c.id));
  if (active.length === 0) return { orders: [], totalCents: 0, unsourced: [], deferred: [], candidates: 0 };

  const offerings = (await db.execute(sql`
    select o.id, o.product_id, o.vendor_id, ven.name vendor_name, ven.preference_rank,
      ven.free_ship_threshold_cents, o.variety, o.pack_label, o.seed_count, o.weight_grams, o.seeds_per_gram,
      o.crop, o.price_cents, o.untreated, o.in_stock
    from vendor_offerings o join vendors ven on ven.id = o.vendor_id
    where o.product_id is not null and o.untreated = true`)) as unknown as {
    id: string; product_id: string; vendor_id: string; vendor_name: string; preference_rank: number;
    free_ship_threshold_cents: number | null; variety: string; pack_label: string | null; seed_count: number | null;
    weight_grams: number | null; seeds_per_gram: number | null; crop: string | null; price_cents: number;
    untreated: boolean; in_stock: boolean;
  }[];

  // Index qualifying (bulk) offerings by product.
  const byProduct = new Map<string, typeof offerings>();
  for (const o of offerings) {
    const seeds = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop });
    if (!seeds || seeds < MIN_PACK_SEEDS) continue;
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
  const deferred: BuyPlan["deferred"] = [];

  for (const c of active) {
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
    // How many seeds to buy: enough to refill a modest number of OUR packets
    // (scaled to demand, floored and capped), measured in our own packet size.
    const targetPackets = Math.min(RESTOCK_MAX_PACKETS, Math.max(RESTOCK_MIN_PACKETS, c.demand));
    const seedsNeeded = Math.min(SEEDS_CAP, targetPackets * (c.packet_seeds || DEFAULT_PACKET_SEEDS));

    // Pick the offering + whole-pack quantity that covers the need for the lowest
    // EFFECTIVE cost: pack total plus a per-extra-pack handling charge, so we don't
    // pick the cheapest per-seed sack (biggest) OR a fragmented pile of tiny packs,
    // but a right-sized pack. Tiebreak: in-stock, fewer packs, less leftover, vendor.
    const scored = opts
      .map((o) => {
        const seeds = normalizeSeedCount({ seedCount: o.seed_count, weightGrams: o.weight_grams, seedsPerGram: o.seeds_per_gram, crop: o.crop }) ?? 0;
        const packs = seeds > 0 ? Math.max(1, Math.ceil(seedsNeeded / seeds)) : 1;
        const lineTotal = packs * o.price_cents;
        return { o, seeds, packs, lineTotal, leftover: packs * seeds - seedsNeeded, per1000: costPer1000Cents(o.price_cents, seeds), eff: lineTotal + (packs - 1) * HANDLING_PER_PACK_CENTS };
      });
    const cmp = (a: (typeof scored)[number], b: (typeof scored)[number]) =>
      a.eff - b.eff || Number(b.o.in_stock) - Number(a.o.in_stock) || a.packs - b.packs || a.leftover - b.leftover || a.o.preference_rank - b.o.preference_rank;
    const capped = scored.filter((x) => x.packs <= MAX_PACKS);
    // Only tiny retail packets exist (each would need more than MAX_PACKS to cover the
    // restock) — a pile of 12 small packets has no margin. Defer it as "no right-sized
    // source" rather than suggest the pile.
    if (!capped.length) {
      const b = scored.slice().sort((a, x) => a.packs - x.packs || a.eff - x.eff)[0]!;
      deferred.push({
        productId: c.id, productName: c.name, stock: c.stock, demand: c.demand, reason: "bulk",
        vendorName: b.o.vendor_name, packLabel: b.o.pack_label, priceCents: b.o.price_cents, seedCount: b.seeds,
      });
      continue;
    }
    const best = capped.slice().sort(cmp)[0]!;
    const o = best.o;

    // Don't push F1/hybrid restocks (seed is expensive) or institutional bulk-only
    // sources into the order; surface them for review instead. "Bulk only" = a pack
    // many times the need, OR a by-weight pack we can't size (no seeds/gram), when it
    // also costs real money. Cheap overshoot (a $63 ounce) still goes in the order.
    const unsizedWeight = best.seeds === 0 && /\b(lb|lbs|pound|oz|ounce|kg|gram|grams)\b/i.test(best.o.pack_label ?? "");
    const bulkOnly = (best.seeds > seedsNeeded * OVERSHOOT_FACTOR || unsizedWeight) && best.lineTotal > BULK_COST_FLOOR;
    if (c.f1 || bulkOnly) {
      deferred.push({
        productId: c.id, productName: c.name, stock: c.stock, demand: c.demand,
        reason: c.f1 ? "f1" : "bulk",
        vendorName: o.vendor_name, packLabel: o.pack_label, priceCents: best.lineTotal, seedCount: best.seeds,
      });
      continue;
    }

    const item: BuyItem = {
      productId: c.id, productName: c.name, stock: c.stock, demand: c.demand, waitlist: c.waitlist,
      offeringId: o.id, vendorName: o.vendor_name, packLabel: o.pack_label, seedCount: best.seeds,
      packsToBuy: best.packs, packPriceCents: o.price_cents, priceCents: best.lineTotal,
      seedsNeeded, targetPackets, costPer1000Cents: best.per1000,
      offeringVariety: o.variety, exact: sameVariety(o.variety, c.name), inStock: o.in_stock,
    };
    const existing = orders.get(o.vendor_id);
    if (existing) { existing.items.push(item); existing.subtotalCents += best.lineTotal; }
    else orders.set(o.vendor_id, {
      vendorId: o.vendor_id, vendorName: o.vendor_name, items: [item], subtotalCents: best.lineTotal,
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
    deferred: deferred.sort((a, b) => b.demand - a.demand),
    candidates: active.length,
  };
}
