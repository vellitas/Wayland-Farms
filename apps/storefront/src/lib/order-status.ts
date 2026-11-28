/** Client-safe order status option lists (mirror the DB enums). */
export const FULFILLMENT_STATUSES = [
  { value: "awaiting_processing", label: "Awaiting processing" },
  { value: "processing", label: "Processing" },
  { value: "shipped", label: "Shipped" },
  { value: "delivered", label: "Delivered" },
  { value: "will_not_deliver", label: "Will not deliver" },
  { value: "returned", label: "Returned" },
] as const;

export const PAYMENT_STATUSES = [
  { value: "paid", label: "Paid" },
  { value: "awaiting_payment", label: "Awaiting payment" },
  { value: "partially_refunded", label: "Partially refunded" },
  { value: "refunded", label: "Refunded" },
  { value: "cancelled", label: "Cancelled" },
  { value: "incomplete", label: "Incomplete" },
] as const;

export function fulfillmentLabel(v: string) {
  return FULFILLMENT_STATUSES.find((s) => s.value === v)?.label ?? v;
}
export function paymentLabel(v: string) {
  return PAYMENT_STATUSES.find((s) => s.value === v)?.label ?? v;
}

/** Statuses that still need merchant action. */
export const OPEN_FULFILLMENT = ["awaiting_processing", "processing"];
