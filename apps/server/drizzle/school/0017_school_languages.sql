ALTER TABLE "school" ADD COLUMN "languages" "language"[] DEFAULT '{"en","ar"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "default_language" "language" DEFAULT 'en' NOT NULL;