import { pgTable, uuid, text, integer, real, boolean, timestamp } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { products } from "./products";

/**
 * Seed vendors and their offerings. The point of this layer is to normalize
 * every way a vendor sells seed (by count, by weight, by pack) to one comparable
 * unit: cost per 1,000 seeds. With that, sourcing becomes an optimization:
 * cheapest qualifying bulk untreated seed, consolidated into few vendors to clear
 * free-shipping thresholds.
 */
export const vendors = pgTable("vendors", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  url: text("url"),
  // Spend needed to earn free shipping, and a typical flat shipping cost otherwise.
  freeShipThresholdCents: integer("free_ship_threshold_cents"),
  shippingFlatCents: integer("shipping_flat_cents"),
  // Lower rank = more preferred when prices are close.
  preferenceRank: integer("preference_rank").notNull().default(100),
  sellsByWeight: boolean("sells_by_weight").notNull().default(false),
  organicFocus: boolean("organic_focus").notNull().default(false),
  notes: text("notes"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorOfferings = pgTable("vendor_offerings", {
  id: uuid("id").defaultRandom().primaryKey(),
  vendorId: uuid("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  // The variety in our catalog, once mapped. Null while unmatched.
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  variety: text("variety").notNull(), // vendor's product name / our reference name
  crop: text("crop"), // pepper | tomato | ... drives the default seeds-per-gram
  url: text("url"),
  packLabel: text("pack_label"), // as listed, e.g. "1/2 oz", "100 seeds", "5 g"
  // Normalized quantity. seedCount is authoritative; weightGrams + seedsPerGram
  // are kept when the vendor sells by weight so the conversion is auditable.
  seedCount: integer("seed_count"),
  weightGrams: real("weight_grams"),
  seedsPerGram: real("seeds_per_gram"),
  priceCents: integer("price_cents").notNull(),
  untreated: boolean("untreated").notNull().default(true),
  organic: boolean("organic").notNull().default(false),
  inStock: boolean("in_stock").notNull().default(true),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  // Monthly refresh proposals (propose + approve). Non-null => pending review.
  proposedPriceCents: integer("proposed_price_cents"),
  proposedInStock: boolean("proposed_in_stock"),
  checkNote: text("check_note"), // e.g. "price 4.99 -> 5.49" or "could not fetch, verify"
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorsRelations = relations(vendors, ({ many }) => ({
  offerings: many(vendorOfferings),
}));

export const vendorOfferingsRelations = relations(vendorOfferings, ({ one }) => ({
  vendor: one(vendors, { fields: [vendorOfferings.vendorId], references: [vendors.id] }),
  product: one(products, { fields: [vendorOfferings.productId], references: [products.id] }),
}));
