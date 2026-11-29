import { db, sql } from "@wayland/db";
import { computeMargin, PACKAGING_CENTS, STRIPE_PCT, STRIPE_FIXED_CENTS } from "./economics";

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
export const MARKET_FLOOR_CENTS = 499; // a selling packet should not sit below this
export const DEMAND_TARGET_CENTS = 649; // target for proven sellers (below Amazon WTP to stay keen online)
export const STRONG_SELLER_UNITS = 5; // all-time units that count as proven demand
export const PACKET_CEILING_CENTS = 1500; // above this we treat it as bulk, not a packet: only the margin rule applies
export const MAX_STEP_PCT = 0.3; // never propose more than a 30% jump at once (demand/market rules)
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
};

export async function getPricingSuggestions(): Promise<{
  suggestions: PricingSuggestion[];
  summary: { reviewed: number; proposals: number; monthlyUpsideCents: number; costed: number };
}> {
  const data = (await db.execute(sql`
    select p.id, p.name, p.slug,
      coalesce(p.price_from_cents, v.price_cents, 0)::int price,
      v.cost_cents,
      coalesce(s.units, 0)::int units,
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

  const suggestions: PricingSuggestion[] = [];
  let reviewed = 0;

  for (const r of data) {
    if (r.price <= 0) continue;
    reviewed++;
    const cost = r.cost_cents;
    const isPacket = r.price <= PACKET_CEILING_CENTS;
    const sells = r.units > 0;

    let target = r.price;
    let rule: PricingRule | null = null;

    // 1. Below target margin (only when we know cost). Hard fix, not step-capped.
    if (cost != null) {
      const floor = marginFloorCents(cost);
      if (floor > target) {
        target = floor;
        rule = "below_margin";
      }
    }

    // 2 & 3. Demand / market anchors apply to selling packets only, and are
    // capped so we never shock a customer with a huge jump.
    if (isPacket && sells) {
      const stepCap = Math.round(r.price * (1 + MAX_STEP_PCT));
      let anchor = 0;
      let anchorRule: PricingRule | null = null;
      if (r.units >= STRONG_SELLER_UNITS && DEMAND_TARGET_CENTS > r.price) {
        anchor = Math.min(DEMAND_TARGET_CENTS, stepCap);
        anchorRule = "demand";
      } else if (MARKET_FLOOR_CENTS > r.price) {
        anchor = Math.min(MARKET_FLOOR_CENTS, stepCap);
        anchorRule = "market_floor";
      }
      if (anchor > target) {
        target = anchor;
        rule = anchorRule;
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
    const monthlyUpsideCents = Math.max(0, perUnitDeltaCents * r.units30d);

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
    });
  }

  // Lead with the biggest proven upside, then below-cost fixes.
  suggestions.sort((a, b) => {
    if (a.rule === "below_margin" && b.rule !== "below_margin") return -1;
    if (b.rule === "below_margin" && a.rule !== "below_margin") return 1;
    return b.monthlyUpsideCents - a.monthlyUpsideCents;
  });

  return {
    suggestions,
    summary: {
      reviewed,
      proposals: suggestions.length,
      monthlyUpsideCents: suggestions.reduce((s, x) => s + x.monthlyUpsideCents, 0),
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
    return `Proven seller (${r.units} sold all-time, ${r.units30d} in the last 30 days) priced below what the market pays. Your Amazon data shows $6-8 willingness-to-pay on packets like this.`;
  }
  return `Selling packet priced below the ${d(MARKET_FLOOR_CENTS)} floor. ${r.units} sold all-time, so demand is real.`;
}
