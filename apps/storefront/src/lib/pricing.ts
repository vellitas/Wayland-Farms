import { db, sql } from "@wayland/db";
import { computeMargin, PACKAGING_CENTS, STRIPE_PCT, STRIPE_FIXED_CENTS } from "./economics";
import { getBulkCostByProduct } from "./bulk-cost";

/**
 * Pricing intelligence. Turns sales history + unit cost into concrete price-raise
 * proposals, in the "propose and you approve" style: nothing changes until you
 * apply it. Every suggestion carries a plain-English reason and a projected
 * profit impact so the call is yours, not a black box.
 *
 * The signals, in priority order:
 *   1. Below-cost / thin margin  -> raise to hit a target margin (hard fix).
 *   2. Proven seller, low price   -> raise toward demand target (WTP headroom).
 *   3. Market floor               -> no selling packet should sit below the floor.
 *
 * Anchors come from the owner's Amazon data: shoppers paid $6-8 for packets that
 * the site lists at $4-5, so there is real room to raise on proven sellers. The
 * constants below are deliberately conservative and easy to tune.
 */

export const MARGIN_TARGET_PCT = 0.65; // floor margin after packaging + fees
export const MARKET_FLOOR_CENTS = 499; // no selling packet should sit below this
export const DEMAND_TARGET_CENTS = 749; // target for proven sellers, toward the top of the $6-8 Amazon WTP band; justified by our larger (cost-aware) packets vs the 10-seed premium houses
export const STRONG_SELLER_UNITS = 10; // all-time units that mark a proven seller (ranked first, higher target)
export const MARGIN_PRICE_CEILING_CENTS = 999; // never propose a cost-based raise above this; higher = bad (small-pack) cost data
export const PACKET_CEILING_CENTS = 1500; // above this we treat it as bulk, not a packet: only the margin rule applies
const ASSUMED_MONTHS_HISTORY = 24; // the catalog carries ~2 years of Ecwid sales; use it to estimate run-rate
const MIN_RAISE_CENTS = 25; // ignore trivially small proposed changes

/** Round up to the nearest charm price (x.49 or x.99). */
export function roundCharm(cents: number): number {
  const dollars = Math.floor(cents / 100);
  const rem = cents - dollars * 100;
  if (rem === 49 || rem === 99) return cents;
  if (rem <= 49) return dollars * 100 + 49;
  return dollars * 100 + 99;
}

/** Lowest price that still clears the target margin, given unit cost. */
function marginFloorCents(costCents: number): number {
  // margin% = (price*(1 - STRIPE_PCT) - cost - PACKAGING - STRIPE_FIXED) / price >= target
  // => price >= (cost + PACKAGING + STRIPE_FIXED) / (1 - STRIPE_PCT - target)
  const denom = 1 - STRIPE_PCT - MARGIN_TARGET_PCT;
  if (denom <= 0) return 0;
  return Math.ceil((costCents + PACKAGING_CENTS + STRIPE_FIXED_CENTS) / denom);
}

export type PricingRule = "below_margin" | "demand" | "market_floor";

export type PricingSuggestion = {
  id: string;
  name: string;
  slug: string;
  currentCents: number;
  suggestedCents: number;
  costCents: number | null;
  units: number; // all-time
  units30d: number;
  rule: PricingRule;
  reason: string;
  currentMarginCents: number | null;
  suggestedMarginCents: number | null;
  // Projected monthly profit change if 30-day volume holds. If cost is unknown we
  // fall back to the revenue delta (still a useful floor on the upside).
  monthlyUpsideCents: number;
  // Bulk sourcing context (null when no bulk source matched this variety).
  bulkCostPer1000Cents: number | null;
  bulkVendor: string | null;
  bulkMatchType: "exact" | "species" | null;
  // Packet recommendation: "count" (small seeds) carries seeds + a weigh-to-pack
  // weight; "weight" (large seeds: beans, corn, squash) means sell by the ounce.
  packetMode: "count" | "weight" | null;
  packetSeeds: number | null;
  packetWeightGrams: number | null;
};

export async function getPricingSuggestions(): Promise<{
  suggestions: PricingSuggestion[];
  summary: { reviewed: number; proposals: number; shown: number; provenSellers: number; monthlyUpsideCents: number; costed: number };
}> {
  const data = (await db.execute(sql`
    select p.id, p.name, p.slug,
      coalesce(p.price_from_cents, v.price_cents, 0)::int price,
      v.cost_cents,
      (coalesce(s.units, 0) + coalesce(p.amazon_units, 0))::int units,
      coalesce(s30.units, 0)::int units30d
    from products p
    join variants v on v.product_id = p.id
    left join (select product_id, sum(quantity) units from order_items group by product_id) s
      on s.product_id = p.id
    left join (
      select oi.product_id, sum(oi.quantity) units
      from order_items oi join orders o on o.id = oi.order_id
      where o.created_at > now() - interval '30 days'
      group by oi.product_id
    ) s30 on s30.product_id = p.id
    where p.enabled = true
    order by units desc nulls last, p.name`)) as unknown as {
    id: string; name: string; slug: string; price: number; cost_cents: number | null; units: number; units30d: number;
  }[];

  const bulk = await getBulkCostByProduct();
  const suggestions: PricingSuggestion[] = [];
  let reviewed = 0;

  for (const r of data) {
    if (r.price <= 0) continue;
    reviewed++;
    const cost = r.cost_cents;
    const isPacket = r.price <= PACKET_CEILING_CENTS;

    let target = r.price;
    let rule: PricingRule | null = null;

    // 1. Below target margin (only when we know cost). We only propose a
    // cost-based raise up to a sane market ceiling: when the unit cost is a small
    // retail pack (not bulk), hitting target margin would require an absurd
    // above-market price, so we skip it rather than recommend it. Those are a
    // sourcing-cost problem (fix via bulk), not a pricing opportunity.
    if (cost != null) {
      const floor = marginFloorCents(cost);
      if (floor > target && floor <= MARGIN_PRICE_CEILING_CENTS) {
        target = floor;
        rule = "below_margin";
      }
    }

    // 2 & 3. Market anchors for selling packets. A proven seller (10+ all-time)
    // is priced to the demand target; any other selling packet is lifted to the
    // market floor. We move straight to the appropriate price rather than a timid
    // step, since the goal is a one-time catalog-wide correction. Bulk and
    // large-format items (above the packet ceiling) are left to the margin rule.
    if (isPacket && r.units > 0) {
      const proven = r.units >= STRONG_SELLER_UNITS;
      const anchor = proven ? DEMAND_TARGET_CENTS : MARKET_FLOOR_CENTS;
      if (anchor > target) {
        target = anchor;
        rule = proven ? "demand" : "market_floor";
      }
    }

    if (!rule) continue;
    const suggested = roundCharm(target);
    if (suggested <= r.price || suggested - r.price < MIN_RAISE_CENTS) continue;

    const curM = computeMargin(r.price, cost);
    const newM = computeMargin(suggested, cost);
    const perUnitDeltaCents = cost != null
      ? newM.marginCents - curM.marginCents
      : suggested - r.price; // revenue delta when cost unknown
    // Recent sales are sparse on a freshly launched site, so when there are no
    // 30-day units we estimate the monthly run-rate from the ~2 years of carried
    // sales history. This keeps the upside honest rather than showing $0.
    const monthlyUnits = r.units30d > 0 ? r.units30d : r.units / ASSUMED_MONTHS_HISTORY;
    const monthlyUpsideCents = Math.max(0, Math.round(perUnitDeltaCents * monthlyUnits));

    const bc = bulk.get(r.id);
    suggestions.push({
      id: r.id,
      name: r.name,
      slug: r.slug,
      currentCents: r.price,
      suggestedCents: suggested,
      costCents: cost,
      units: r.units,
      units30d: r.units30d,
      rule,
      reason: reasonFor(rule, r, suggested, cost, curM.marginPct),
      currentMarginCents: cost != null ? curM.marginCents : null,
      suggestedMarginCents: cost != null ? newM.marginCents : null,
      monthlyUpsideCents,
      bulkCostPer1000Cents: bc?.costPer1000Cents ?? null,
      bulkVendor: bc?.vendorName ?? null,
      bulkMatchType: bc?.matchType ?? null,
      packetMode: bc?.packet.mode ?? null,
      packetSeeds: bc?.packet.mode === "count" ? bc.packet.seeds : null,
      packetWeightGrams: bc?.packet.mode === "count" ? bc.packet.weightGrams : null,
    });
  }

  // Proven sellers first (your priority), then below-cost fixes, then the rest
  // of the catalog lifted to the floor. Within each tier, lead with demand.
  const tier = (r: PricingSuggestion) => (r.rule === "demand" ? 0 : r.rule === "below_margin" ? 1 : 2);
  suggestions.sort((a, b) => tier(a) - tier(b) || b.units - a.units || b.monthlyUpsideCents - a.monthlyUpsideCents);

  const monthlyUpsideCents = suggestions.reduce((s, x) => s + x.monthlyUpsideCents, 0);
  return {
    suggestions,
    summary: {
      reviewed,
      proposals: suggestions.length,
      shown: suggestions.length,
      provenSellers: suggestions.filter((s) => s.rule === "demand").length,
      monthlyUpsideCents,
      costed: data.filter((r) => r.cost_cents != null).length,
    },
  };
}

function reasonFor(
  rule: PricingRule,
  r: { units: number; units30d: number },
  suggested: number,
  cost: number | null,
  curPct: number,
): string {
  const d = (c: number) => `$${(c / 100).toFixed(2)}`;
  if (rule === "below_margin") {
    const pct = Math.round(curPct * 100);
    return cost != null
      ? `Margin is only ${pct}% at today's price after packaging and fees. ${d(suggested)} restores a healthy ${Math.round(MARGIN_TARGET_PCT * 100)}% target margin.`
      : `Priced below the margin target.`;
  }
  if (rule === "demand") {
    const recent = r.units30d > 0 ? `, ${r.units30d} in the last 30 days` : "";
    return `Proven seller (${r.units} sold all-time${recent}) priced below what the market pays. Your Amazon data shows $6-8 willingness-to-pay on packets like this, so ${d(suggested)} is well supported.`;
  }
  return `Selling packet priced below the ${d(MARKET_FLOOR_CENTS)} market floor (${r.units} sold all-time). ${d(suggested)} brings it in line with the rest of the catalog.`;
}
