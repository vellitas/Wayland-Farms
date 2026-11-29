import { pgTable, uuid, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Stored competitor/market digests produced by the competitor-watcher (Claude
 * with web search). One row per run; the Trends admin page shows the latest.
 */
export const competitorReports = pgTable("competitor_reports", {
  id: uuid("id").defaultRandom().primaryKey(),
  html: text("html").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
