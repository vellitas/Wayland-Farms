/**
 * Unit economics. Turns price + unit cost into margin and the maximum you can
 * spend to acquire a sale (the gate for advertising). Global per-order costs are
 * constants here for now; edit them as your real numbers firm up.
 *
 * Note: shipping is excluded from product margin because the customer pays it at
 * checkout. If the flat untracked option is priced below your true postage, that
 * subsidy is a separate line to watch.
 */

export const PACKAGING_CENTS = 30; // mailer, label, handling per item
export const STRIPE_PCT = 0.029;
export const STRIPE_FIXED_CENTS = 30; // per transaction (approximated per item)

export type Margin = {
  priceCents: number;
  costCents: number | null;
  known: boolean;
  variableCostCents: number; // unit cost + packaging + payment fee
  marginCents: number;
  marginPct: number; // 0..1
  maxAcquisitionCents: number; // most you can pay to win a sale and still break even
};

export function computeMargin(priceCents: number, costCents: number | null): Margin {
  if (costCents == null || Number.isNaN(costCents)) {
    return {
      priceCents,
      costCents: null,
      known: false,
      variableCostCents: 0,
      marginCents: 0,
      marginPct: 0,
      maxAcquisitionCents: 0,
    };
  }
  const fee = Math.round(priceCents * STRIPE_PCT) + STRIPE_FIXED_CENTS;
  const variable = costCents + PACKAGING_CENTS + fee;
  const margin = priceCents - variable;
  const pct = priceCents > 0 ? margin / priceCents : 0;
  return {
    priceCents,
    costCents,
    known: true,
    variableCostCents: variable,
    marginCents: margin,
    marginPct: pct,
    maxAcquisitionCents: Math.max(0, margin),
  };
}
