import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { products } from "./products";

/**
 * A purchasable SKU under a product. For seeds this is the packet size
 * (e.g. "Packet · 25 seeds", "1/4 oz", "1 lb") — one variety → many variants.
 * Inventory lives here (per-SKU stock), matching Ecwid's model.
 */
export const variants = pgTable("variants", {
  id: uuid("id").defaultRandom().primaryKey(),
  ecwidId: integer("ecwid_id").unique(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),

  sku: text("sku").notNull().unique(),
  name: text("name").notNull(), // "Packet", "1/4 oz", etc.
  priceCents: integer("price_cents").notNull(),
  compareAtPriceCents: integer("compare_at_price_cents"),
  costCents: integer("cost_cents"), // unit cost (seed + packet) for margin math; null = unknown

  // Unit economics for the PDP "per seed" comparison growers want.
  seedCount: integer("seed_count"),
  weightGrams: integer("weight_grams"), // shipping weight

  // Inventory (per-SKU). trackInventory=false → always purchasable.
  // `stock` is LOCAL inventory (what we ship: web + Amazon FBM). `amazonStock` is
  // units sent to Amazon FBA (Amazon ships those). Sending to FBA moves local→amazon.
  stock: integer("stock").notNull().default(0),
  amazonStock: integer("amazon_stock").notNull().default(0),
  lowStockThreshold: integer("low_stock_threshold"),

  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const variantsRelations = relations(variants, ({ one }) => ({
  product: one(products, {
    fields: [variants.productId],
    references: [products.id],
  }),
}));
