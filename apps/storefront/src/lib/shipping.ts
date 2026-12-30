/**
 * Shipping options presented at checkout. Value-based (not weight-based) because
 * seed orders are light and ~98% of variants carry no weight data.
 *
 * Strategy (per the owner): offer a cheap untracked first-class option to lift
 * conversion, with a tracked option always available. Above a value threshold,
 * only tracked ships, proof of delivery protects higher-value orders from
 * fraudulent "never arrived" refunds.
 *
 * Edit these constants to retune rates.
 */
export type ShippingTier = {
  id: string;
  label: string;
  amountCents: number;
  minDays: number;
  maxDays: number;
};

const FIRST_CLASS: ShippingTier = {
  id: "first_class",
  label: "First-Class Mail, no tracking",
  amountCents: 249,
  minDays: 3,
  maxDays: 8,
};

const TRACKED: ShippingTier = {
  id: "tracked",
  label: "USPS Ground Advantage, tracked",
  amountCents: 550,
  minDays: 3,
  maxDays: 7,
};

/** Orders at or above this subtotal must ship tracked (proof of delivery). */
export const TRACKED_REQUIRED_OVER_CENTS = 5000;

/** Mailer/envelope weight added to seed content for rate calculation. */
export const PACKAGING_GRAMS = 20;

export function toParcelOunces(contentGrams: number): number {
  return (contentGrams + PACKAGING_GRAMS) / 28.3495;
}

export function shippingTiersFor(subtotalCents: number): ShippingTier[] {
  return subtotalCents >= TRACKED_REQUIRED_OVER_CENTS ? [TRACKED] : [FIRST_CLASS, TRACKED];
}

/** First-class mail (no tracking) is only viable for light, lower-value orders. */
export const FIRST_CLASS_MAX_GRAMS = 350;

export type ShipOption = { label: string; amountCents: number; minDays: number; maxDays: number };

/**
 * Final options shown to the customer: our flat untracked first-class (for
 * light/low-value orders) + the cheapest live tracked carrier rates. Falls back
 * to flat tiers if no live rates are available.
 */
export function composeShippingOptions(
  subtotalCents: number,
  contentGrams: number,
  liveRates: ShipOption[],
): ShipOption[] {
  const out: ShipOption[] = [];
  if (subtotalCents < TRACKED_REQUIRED_OVER_CENTS && contentGrams <= FIRST_CLASS_MAX_GRAMS) {
    out.push(FIRST_CLASS);
  }
  if (liveRates.length > 0) {
    out.push(...liveRates.slice(0, 3));
  } else {
    // No live carrier rates (the customer skipped the optional ZIP, or EasyPost is
    // unavailable): always offer the flat tracked option so tracked shipping is
    // selectable regardless. Without this, a light low-value order showed ONLY the
    // untracked First-Class tier.
    out.push(TRACKED);
  }
  if (out.length === 0) out.push(...shippingTiersFor(subtotalCents));

  const seen = new Set<string>();
  const final: ShipOption[] = [];
  for (const o of out) {
    if (seen.has(o.label)) continue;
    seen.add(o.label);
    final.push(o);
    if (final.length >= 5) break; // Stripe max
  }
  return final;
}
