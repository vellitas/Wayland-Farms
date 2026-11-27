import { pgEnum } from "drizzle-orm/pg-core";

/**
 * Order status is a two-axis model mirroring Ecwid so migrated orders map 1:1.
 * Axis 1 — payment; Axis 2 — fulfillment.
 */
export const paymentStatus = pgEnum("payment_status", [
  "awaiting_payment",
  "paid",
  "cancelled",
  "refunded",
  "partially_refunded",
  "incomplete",
]);

export const fulfillmentStatus = pgEnum("fulfillment_status", [
  "awaiting_processing",
  "processing",
  "shipped",
  "delivered",
  "will_not_deliver",
  "returned",
]);

/** Seed-specific merchandising facets. Nullable on non-seed products (tools, supplies). */
export const pollinationType = pgEnum("pollination_type", [
  "open_pollinated",
  "hybrid", // F1
  "heirloom",
]);

export const sunRequirement = pgEnum("sun_requirement", [
  "full_sun",
  "part_sun",
  "part_shade",
  "full_shade",
]);

/** Broad catalog grouping distinct from the (crop-specific) category tree. */
export const productKind = pgEnum("product_kind", [
  "seed",
  "plant", // live goods / transplants — seasonal ship windows
  "supply", // tools, soil, trays
  "gift_card",
  "digital",
]);
