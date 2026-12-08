CREATE TYPE "public"."schedule_f_category" AS ENUM('resale_items', 'seeds_plants', 'supplies', 'freight', 'chemicals', 'fertilizers', 'repairs', 'storage', 'utilities', 'rent_lease', 'insurance', 'taxes_licenses', 'car_truck', 'fuel', 'other');--> statement-breakpoint
ALTER TYPE "public"."purchase_order_status" ADD VALUE 'draft' BEFORE 'on_order';--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD COLUMN "schedule_f_category" "schedule_f_category";--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "shipping_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "tax_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "email_from" text;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "raw_text" text;