import { pgTable, pgEnum, uuid, text, integer, timestamp } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { vendors } from "./vendors";
import { vendorOfferings } from "./vendors";
import { products } from "./products";
import { variants } from "./variants";

/**
 * Seed we have actually BOUGHT from a vendor, before it arrives and gets packed.
 * This closes the loop on the buy plan: once a variety is on order it should stop
 * being suggested, and when the seed is received we convert it into packet stock.
 *
 * A purchase order is a vendor + a set of line items (one per variety/pack bought).
 * Receiving is per item: pick which of our variants (packet size) the seed becomes
 * and how many packets it yields, then that variant's stock is incremented.
 */
export const purchaseOrderStatus = pgEnum("purchase_order_status", [
  "draft", // parsed from an emailed receipt, awaiting the owner's review
  "on_order", // placed with the vendor, not yet in hand
  "received", // seed arrived and stock was added
  "cancelled",
]);

/**
 * Schedule F expense buckets (the owner files Schedule F). Seed bought to repack
 * and resell is a cost of resale items (Part I, line 1b); everything else maps to
 * a Part II expense line. Drives the year-end tax report.
 */
export const scheduleFCategory = pgEnum("schedule_f_category", [
  "resale_items", // Part I, line 1b - cost of seed/goods bought for resale
  "seeds_plants", // line 26 - seeds and plants (grown, not resold)
  "supplies", // line 28 - supplies purchased (packaging, labels, office)
  "freight", // line 18 - freight and trucking (EasyPost postage, inbound shipping)
  "chemicals", // line 11
  "fertilizers", // line 17 - fertilizers and lime
  "repairs", // line 25 - repairs and maintenance
  "storage", // line 27 - storage and warehousing
  "utilities", // line 30
  "rent_lease", // line 24
  "insurance", // line 20
  "taxes_licenses", // line 29 - taxes
  "car_truck", // line 10 - car and truck expenses
  "fuel", // line 19 - gasoline, fuel, oil
  "other", // line 32 - other expenses
]);

export const purchaseOrders = pgTable("purchase_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  vendorId: uuid("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
  // Snapshot of the vendor name so the record reads right even if the vendor row changes.
  vendorName: text("vendor_name").notNull(),
  status: purchaseOrderStatus("status").notNull().default("on_order"),
  reference: text("reference"), // vendor order number / confirmation, if any
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  // Money. totalCents is the line-item subtotal; grand total = subtotal + shipping + tax.
  totalCents: integer("total_cents").notNull().default(0),
  shippingCents: integer("shipping_cents").notNull().default(0),
  taxCents: integer("tax_cents").notNull().default(0),
  // Inbound shipment tracking from the vendor, added as it arrives. Free text so it can
  // hold one or several (comma-separated) carrier tracking numbers for a split shipment.
  trackingNumber: text("tracking_number"),
  // Provenance: "manual" (entered in admin) or "email" (parsed from a forwarded receipt).
  source: text("source").notNull().default("manual"),
  emailFrom: text("email_from"), // sender of the forwarded receipt, when source = email
  rawText: text("raw_text"), // the receipt text we parsed, kept for audit/re-parse
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrderItems = pgTable("purchase_order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  // Our catalog variety this seed restocks. Null if it does not map to a product.
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  // The specific vendor offering bought, when it matched one in sourcing.
  offeringId: uuid("offering_id").references(() => vendorOfferings.id, { onDelete: "set null" }),
  description: text("description").notNull(), // vendor's line as ordered, e.g. "Santa Fe Grande 1 oz"
  packLabel: text("pack_label"), // "0.25 oz", "1 oz", "500 mg Packet"
  quantity: integer("quantity").notNull().default(1), // number of packs bought
  seedCount: integer("seed_count"), // seeds in ONE pack (estimate ok)
  unitPriceCents: integer("unit_price_cents").notNull(), // price of ONE pack
  // Schedule F bucket for this line. Seed for resale defaults to resale_items;
  // postage to freight; office/packaging to supplies. Null = not yet categorized.
  scheduleFCategory: scheduleFCategory("schedule_f_category"),
  // Receiving: the seed becomes packets of one of our variants.
  stockedVariantId: uuid("stocked_variant_id").references(() => variants.id, { onDelete: "set null" }),
  packetsAdded: integer("packets_added"),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrdersRelations = relations(purchaseOrders, ({ one, many }) => ({
  vendor: one(vendors, { fields: [purchaseOrders.vendorId], references: [vendors.id] }),
  items: many(purchaseOrderItems),
}));

export const purchaseOrderItemsRelations = relations(purchaseOrderItems, ({ one }) => ({
  order: one(purchaseOrders, { fields: [purchaseOrderItems.purchaseOrderId], references: [purchaseOrders.id] }),
  product: one(products, { fields: [purchaseOrderItems.productId], references: [products.id] }),
  offering: one(vendorOfferings, { fields: [purchaseOrderItems.offeringId], references: [vendorOfferings.id] }),
  variant: one(variants, { fields: [purchaseOrderItems.stockedVariantId], references: [variants.id] }),
}));
