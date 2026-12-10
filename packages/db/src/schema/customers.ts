import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export type Address = {
  name?: string;
  company?: string;
  street1?: string;
  street2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
};

export const customers = pgTable("customers", {
  id: uuid("id").defaultRandom().primaryKey(),
  ecwidId: integer("ecwid_id").unique(),
  // Supabase Auth user id (auth.users.id); linked when they create an account, null for guests.
  authUserId: uuid("auth_user_id").unique(),
  email: text("email").notNull().unique(),
  firstName: text("first_name"),
  lastName: text("last_name"),
  phone: text("phone"),
  acceptsMarketing: boolean("accepts_marketing").notNull().default(false),
  // Where a marketing opt-in came from (e.g. "amazon-insert") and the one-time welcome
  // discount code issued to that email, so we never issue a second.
  marketingSource: text("marketing_source"),
  welcomeCode: text("welcome_code"),
  // Saved addresses; the default appears first.
  addresses: jsonb("addresses").$type<Address[]>().notNull().default([]),
  // Hardiness zone drives planting-calendar + zone personalization (UX differentiator).
  hardinessZone: text("hardiness_zone"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customersRelations = relations(customers, ({ many }) => ({
  // orders defined in orders.ts to avoid a circular import at module load
}));
