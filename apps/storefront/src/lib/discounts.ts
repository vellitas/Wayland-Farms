import "server-only";
import type Stripe from "stripe";
import { getStripe } from "./stripe";

/**
 * Discount codes, backed by Stripe Promotion Codes (+ Coupons). Stripe is the
 * single source of truth — it validates the code, min-order, usage caps, and
 * expiry at checkout, and the redeemed amount lands on order.discountCents via
 * the webhook (session.total_details.amount_discount). We just manage the codes
 * from the admin and enable the entry field with allow_promotion_codes.
 */

export type DiscountKind = "percent" | "fixed";

export type DiscountView = {
  id: string; // promo_... (promotion code id)
  code: string;
  active: boolean;
  kind: DiscountKind;
  value: number; // percent (1–100) or cents off
  minSubtotalCents: number | null;
  maxRedemptions: number | null;
  timesRedeemed: number;
  expiresAt: number | null; // unix seconds
  created: number;
};

function toView(pc: Stripe.PromotionCode): DiscountView {
  const c = pc.promotion.coupon;
  const coupon = typeof c === "object" && c !== null ? c : null;
  const kind: DiscountKind = coupon?.percent_off != null ? "percent" : "fixed";
  return {
    id: pc.id,
    code: pc.code,
    active: pc.active,
    kind,
    value: kind === "percent" ? (coupon?.percent_off ?? 0) : (coupon?.amount_off ?? 0),
    minSubtotalCents: pc.restrictions?.minimum_amount ?? null,
    maxRedemptions: pc.max_redemptions ?? null,
    timesRedeemed: pc.times_redeemed,
    expiresAt: pc.expires_at ?? null,
    created: pc.created,
  };
}

export async function listDiscounts(): Promise<DiscountView[]> {
  const stripe = getStripe();
  const codes = await stripe.promotionCodes.list({ limit: 100, expand: ["data.promotion.coupon"] });
  return codes.data.map(toView).sort((a, b) => b.created - a.created);
}

export type CreateDiscountInput = {
  code: string;
  kind: DiscountKind;
  value: number; // percent 1–100, or cents off
  minSubtotalCents: number | null;
  maxRedemptions: number | null;
  expiresAt: number | null; // unix seconds
};

export async function createDiscount(input: CreateDiscountInput): Promise<void> {
  const stripe = getStripe();
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{3,40}$/.test(code)) {
    throw new Error("Code must be 3–40 letters/numbers, no spaces.");
  }
  if (input.kind === "percent" && (input.value < 1 || input.value > 100)) {
    throw new Error("Percent must be between 1 and 100.");
  }
  if (input.kind === "fixed" && input.value < 1) {
    throw new Error("Amount off must be greater than $0.");
  }

  const coupon = await stripe.coupons.create(
    input.kind === "percent"
      ? { percent_off: input.value, duration: "once", name: code }
      : { amount_off: input.value, currency: "usd", duration: "once", name: code },
  );

  await stripe.promotionCodes.create({
    promotion: { type: "coupon", coupon: coupon.id },
    code,
    max_redemptions: input.maxRedemptions ?? undefined,
    expires_at: input.expiresAt ?? undefined,
    restrictions: input.minSubtotalCents
      ? { minimum_amount: input.minSubtotalCents, minimum_amount_currency: "usd" }
      : undefined,
  });
}

/** Enable/disable a code (Stripe stops accepting it when inactive). */
export async function setDiscountActive(promoId: string, active: boolean): Promise<void> {
  const stripe = getStripe();
  await stripe.promotionCodes.update(promoId, { active });
}
