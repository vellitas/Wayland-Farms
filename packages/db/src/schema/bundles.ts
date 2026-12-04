import { integer, pgTable, uuid } from "drizzle-orm/pg-core";
import { products } from "./products";

/**
 * A bundle is a normal product that is composed of other products. A product is a
 * "bundle" when it has rows here as bundle_product_id. Lets us sell a themed
 * collection (rare hero + cheap complements) whose blended margin clears the floor,
 * while still knowing the components for COGS and packing.
 */
export const bundleComponents = pgTable("bundle_components", {
  id: uuid("id").defaultRandom().primaryKey(),
  bundleProductId: uuid("bundle_product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  componentProductId: uuid("component_product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  quantity: integer("quantity").notNull().default(1),
  position: integer("position").notNull().default(0),
});
