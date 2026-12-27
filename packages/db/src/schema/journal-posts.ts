import { pgTable, uuid, text, integer, timestamp, jsonb } from "drizzle-orm/pg-core";

/**
 * Journal (blog) posts authored in the admin, usually drafted by Claude and then
 * reviewed and published by hand. Fact-based growing guidance written to be
 * useful and citable by AI answer engines; `faqs` becomes FAQPage schema on the
 * public post. The five original posts still live in code (lib/journal.ts); the
 * public pages merge those with published rows here.
 */
export const journalPosts = pgTable("journal_posts", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  dek: text("dek").notNull(),
  category: text("category").notNull().default("Growing"),
  bodyHtml: text("body_html").notNull(),
  // When set, this post is a variety Grower's Guide for a product; powers the
  // product <-> guide cross-link that promotes the listing.
  productId: uuid("product_id"),
  faqs: jsonb("faqs").$type<{ q: string; a: string }[]>().notNull().default([]),
  readingMinutes: integer("reading_minutes").notNull().default(5),
  status: text("status").notNull().default("draft"), // draft | scheduled | published
  publishAt: timestamp("publish_at", { withTimezone: true }), // when a scheduled post should go live
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
