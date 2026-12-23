ALTER TABLE "result" ADD COLUMN "handed_in_since" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Until now a hand-in took the missing mark away, except from a quiz with a typed score, which only moved its time.
UPDATE "result" SET "handed_in_since" = true WHERE "status" = 'missing' AND "submitted_at" > "graded_at";--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "closed_grades" jsonb DEFAULT '{"rules":"keep","scores":"chosen"}'::jsonb NOT NULL;
