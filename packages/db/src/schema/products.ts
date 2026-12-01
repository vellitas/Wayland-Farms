import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { pollinationType, productKind, sunRequirement } from "./enums";
import { productCategories } from "./categories";
import { variants } from "./variants";

export const products = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  ecwidId: integer("ecwid_id").unique(), // provenance from migration

  // --- Core commerce ---
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  kind: productKind("kind").notNull().default("seed"),
  shortDescription: text("short_description"),
  description: text("description"), // long HTML/markdown — doubles as growing guide
  enabled: boolean("enabled").notNull().default(true),
  featured: boolean("featured").notNull().default(false),
  // Where we source the seed from (editable; seeded from legacy SKU prefix).
  supplier: text("supplier"),
  // Direct supplier reorder link, surfaced in the restock workflow.
  supplierUrl: text("supplier_url"),

  // All-time Amazon units sold (FBA + FBM combined), imported from Seller Central
  // reports and mapped to our catalog. Site order history lives in order_items;
  // this plus that is the product's true total demand.
  amazonUnits: integer("amazon_units").notNull().default(0),

  // Price shown as "from" — the authoritative per-variant price lives on variants.
  // Denormalized here for cheap list/sort/filter without joining every variant.
  priceFromCents: integer("price_from_cents"),
  compareAtPriceCents: integer("compare_at_price_cents"),

  // --- Seed-specific merchandising facets (nullable on supplies/tools) ---
  latinName: text("latin_name"),
  commonNames: text("common_names").array(), // search synonyms
  pollination: pollinationType("pollination"),
  organic: boolean("organic").notNull().default(false),
  daysToMaturity: integer("days_to_maturity"), // single number; bucket in query layer
  sun: sunRequirement("sun"),
  spacingInches: integer("spacing_inches"),
  plantingDepthInches: text("planting_depth_inches"), // e.g. "1/4" — fractional, keep text
  germinationDays: text("germination_days"), // e.g. "7-14"
  heightInches: integer("height_inches"),
  hardinessZones: text("hardiness_zones"), // e.g. "3-9"
  diseaseResistance: text("disease_resistance").array(), // pathogen codes/names
  // Flexible bag for crop-specific attributes that aren't worth a column yet
  // (growth habit, AAS winner, container-suitable, etc.). Facet schema reads this.
  attributes: jsonb("attributes").$type<Record<string, string | string[] | boolean>>(),

  // --- SEO ---
  seoTitle: text("seo_title"),
  seoDescription: text("seo_description"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const productImages = pgTable("product_images", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  url: text("url").notNull(), // R2/Cloudflare Images URL after re-hosting
  originalUrl: text("original_url"), // the Ecwid URL we migrated from
  alt: text("alt"),
  position: integer("position").notNull().default(0),
});

export const productsRelations = relations(products, ({ many }) => ({
  variants: many(variants),
  images: many(productImages),
  categories: many(productCategories),
}));

export const productImagesRelations = relations(productImages, ({ one }) => ({
  product: one(products, {
    fields: [productImages.productId],
    references: [products.id],
  }),
}));
