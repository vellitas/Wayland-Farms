/**
 * Shipping options presented at checkout. Value-based (not weight-based) because
 * seed orders are light and ~98% of variants carry no weight data.
 *
 * Strategy (per the owner): offer a cheap untracked first-class option to lift
 * conversion, with a tracked option always available. Above a value threshold,
 * only tracked ships — proof of delivery protects higher-value orders from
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
  label: "First-Class Mail — no tracking",
  amountCents: 250,
  minDays: 3,
  maxDays: 8,
};

const TRACKED: ShippingTier = {
  id: "tracked",
  label: "USPS Ground Advantage — tracked",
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
