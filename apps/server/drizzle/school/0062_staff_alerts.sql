ALTER TABLE "announcement" ADD COLUMN "alert_to" text;--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "staff_alerts" boolean DEFAULT true NOT NULL;