import { pgTable, uuid, text, timestamp, unique } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { products } from "./products";

/**
 * Back-in-stock waitlist. A shopper on a sold-out product leaves their email;
 * when the product's stock goes from 0 → positive, we email everyone still
 * pending and stamp notified_at. One row per (product, email).
 */
export const stockNotifications = pgTable(
  "stock_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
  },
  (t) => [unique("stock_notifications_product_email").on(t.productId, t.email)],
);

export const stockNotificationsRelations = relations(stockNotifications, ({ one }) => ({
  product: one(products, {
    fields: [stockNotifications.productId],
    references: [products.id],
  }),
}));
