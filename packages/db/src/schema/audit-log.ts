import { pgTable, uuid, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Admin access + mutation audit trail, focused on access to customer PII (viewing,
 * printing, and editing orders, which carry shipping addresses). Required to attest
 * audit logging for Amazon's SP-API data-protection review. Retained ~6 months, then
 * purged by the purge-audit-log cron.
 */
export const auditLog = pgTable("audit_log", {
  id: uuid("id").defaultRandom().primaryKey(),
  actor: text("actor"), // the admin's email (null if unresolved)
  action: text("action").notNull(), // e.g. "view_order", "print_packing_slip", "update_order", "update_address"
  target: text("target"), // the resource id (order id, etc.)
  detail: text("detail"),
  ip: text("ip"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
