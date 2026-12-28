ALTER TABLE "announcement" ADD COLUMN "last_day" text;--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "news_days" integer DEFAULT 14 NOT NULL;