import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { fulfillmentStatus, paymentStatus } from "./enums";
import { customers, type Address } from "./customers";
import { products } from "./products";
import { variants } from "./variants";

export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  ecwidId: integer("ecwid_id").unique(),
  // Internal sequential number (distinct from the uuid). Allocated at creation.
  orderNumber: integer("order_number").notNull().unique(),
  // Human-facing order number, e.g. "WF-261201-03" (WF + date + that day's count).
  // This is what shows on the packing slip, admin, and emails. For Amazon orders
  // we show the Amazon order number here instead.
  displayNumber: text("display_number"),

  // Sales channel: "web" (our Stripe storefront) or "amazon" (imported via SP-API).
  channel: text("channel").notNull().default("web"),
  // External order id for non-web channels (the Amazon order number). Unique so a
  // re-sync never duplicates an order.
  externalId: text("external_id").unique(),

  customerId: uuid("customer_id").references(() => customers.id),
  email: text("email").notNull(), // captured even for guest checkout

  paymentStatus: paymentStatus("payment_status").notNull().default("awaiting_payment"),
  fulfillmentStatus: fulfillmentStatus("fulfillment_status")
    .notNull()
    .default("awaiting_processing"),

  // Money (integer cents).
  subtotalCents: integer("subtotal_cents").notNull().default(0),
  discountCents: integer("discount_cents").notNull().default(0),
  taxCents: integer("tax_cents").notNull().default(0),
  shippingCents: integer("shipping_cents").notNull().default(0),
  totalCents: integer("total_cents").notNull().default(0),
  refundedCents: integer("refunded_cents").notNull().default(0),
  currency: text("currency").notNull().default("usd"),

  // Stripe linkage — the Checkout Session id is the idempotency key for fulfillment.
  stripeSessionId: text("stripe_session_id").unique(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),

  shippingName: text("shipping_name"),
  shippingAddress: jsonb("shipping_address").$type<Address>(),
  billingAddress: jsonb("billing_address").$type<Address>(),
  shippingMethod: text("shipping_method"), // what the customer chose at checkout
  shippingLabelService: text("shipping_label_service"), // the service actually purchased (or "stamp")
  trackingNumber: text("tracking_number"),
  shippingLabelUrl: text("shipping_label_url"), // EasyPost postage label (PDF/PNG)
  customerNote: text("customer_note"),
  staffNote: text("staff_note"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orderItems = pgTable("order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  // Soft references — keep the sale record even if the product/variant is later deleted.
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  variantId: uuid("variant_id").references(() => variants.id, { onDelete: "set null" }),
  // Snapshot fields so the line item is self-describing forever.
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  variantName: text("variant_name"),
  quantity: integer("quantity").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
});

export const refunds = pgTable("refunds", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason"),
  stripeRefundId: text("stripe_refund_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, {
    fields: [orders.customerId],
    references: [customers.id],
  }),
  items: many(orderItems),
  refunds: many(refunds),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
}));

export const refundsRelations = relations(refunds, ({ one }) => ({
  order: one(orders, { fields: [refunds.orderId], references: [orders.id] }),
}));
