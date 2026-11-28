import { pgTable, uuid, text, integer, timestamp } from "drizzle-orm/pg-core";

/**
 * Abandoned checkouts. When a Stripe Checkout Session expires without payment
 * (and the shopper had entered an email), we record it here and send a branded
 * recovery email with Stripe's recovery URL. recoveredAt is stamped (best-effort
 * by email) when a later order comes in from the same address.
 */
export const abandonedCarts = pgTable("abandoned_carts", {
  id: uuid("id").defaultRandom().primaryKey(),
  stripeSessionId: text("stripe_session_id").notNull().unique(),
  email: text("email").notNull(),
  amountTotalCents: integer("amount_total_cents").notNull().default(0),
  itemsSummary: text("items_summary"),
  recoveryUrl: text("recovery_url"),
  emailedAt: timestamp("emailed_at", { withTimezone: true }),
  recoveredAt: timestamp("recovered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
