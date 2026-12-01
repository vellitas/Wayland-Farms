ALTER TABLE "vendor_offerings" ADD COLUMN "proposed_price_cents" integer;--> statement-breakpoint
ALTER TABLE "vendor_offerings" ADD COLUMN "proposed_in_stock" boolean;--> statement-breakpoint
ALTER TABLE "vendor_offerings" ADD COLUMN "check_note" text;