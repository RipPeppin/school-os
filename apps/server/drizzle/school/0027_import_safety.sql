ALTER TABLE "person" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "imported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "result" ADD COLUMN "read_only" boolean DEFAULT false NOT NULL;