import { pgTable, uuid, text, integer, date, timestamp } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { variants } from "./variants";
import { products } from "./products";
import { purchaseOrderItems } from "./purchase-orders";

/**
 * A received batch of seed for one variety, with its germination test and traceability
 * data. US seed law requires a germination percentage and test date on the packet, so
 * every lot we pack from needs this on file; it also lets us trace a packet back to the
 * supplier lot if there is ever a problem. One row per received line (per PO item).
 */
export const seedLots = pgTable("seed_lots", {
  id: uuid("id").defaultRandom().primaryKey(),
  // The SKU (packet) this lot stocks, and its product, for quick lookup.
  variantId: uuid("variant_id").references(() => variants.id, { onDelete: "set null" }),
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  // Where the seed came from (provenance back to the received purchase line).
  purchaseOrderItemId: uuid("purchase_order_item_id").references(() => purchaseOrderItems.id, { onDelete: "set null" }),
  supplier: text("supplier"), // e.g. "True Leaf Market"
  vendorSku: text("vendor_sku"), // the supplier's SKU / item number
  lotCode: text("lot_code"), // the supplier's lot number for traceability
  // Germination test (required on the seed label).
  germinationPct: integer("germination_pct"),
  germTestDate: date("germ_test_date"),
  // How we packed it: seeds per packet and how many packets this lot yielded.
  seedsPerPacket: integer("seeds_per_packet"),
  packetsAdded: integer("packets_added"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const seedLotsRelations = relations(seedLots, ({ one }) => ({
  variant: one(variants, { fields: [seedLots.variantId], references: [variants.id] }),
  product: one(products, { fields: [seedLots.productId], references: [products.id] }),
}));
