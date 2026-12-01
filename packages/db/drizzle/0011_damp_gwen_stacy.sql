CREATE TABLE "vendor_offerings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"product_id" uuid,
	"variety" text NOT NULL,
	"crop" text,
	"url" text,
	"pack_label" text,
	"seed_count" integer,
	"weight_grams" real,
	"seeds_per_gram" real,
	"price_cents" integer NOT NULL,
	"untreated" boolean DEFAULT true NOT NULL,
	"organic" boolean DEFAULT false NOT NULL,
	"in_stock" boolean DEFAULT true NOT NULL,
	"last_checked_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"free_ship_threshold_cents" integer,
	"shipping_flat_cents" integer,
	"preference_rank" integer DEFAULT 100 NOT NULL,
	"sells_by_weight" boolean DEFAULT false NOT NULL,
	"organic_focus" boolean DEFAULT false NOT NULL,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vendor_offerings" ADD CONSTRAINT "vendor_offerings_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_offerings" ADD CONSTRAINT "vendor_offerings_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;