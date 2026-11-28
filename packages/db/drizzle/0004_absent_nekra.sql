CREATE TABLE "abandoned_carts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stripe_session_id" text NOT NULL,
	"email" text NOT NULL,
	"amount_total_cents" integer DEFAULT 0 NOT NULL,
	"items_summary" text,
	"recovery_url" text,
	"emailed_at" timestamp with time zone,
	"recovered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "abandoned_carts_stripe_session_id_unique" UNIQUE("stripe_session_id")
);
