ALTER TABLE "school" ALTER COLUMN "memo_settings" SET DEFAULT '{"auto":true,"day":5,"time":"16:00","addByDay":4,"addByTime":"15:00","check":true,"allStaff":true,"skipNoSchool":true,"changeWait":10}'::jsonb;--> statement-breakpoint
ALTER TABLE "memo_item" ADD COLUMN "told" jsonb;--> statement-breakpoint
-- Readers hear of a changed day after ten quiet minutes, unless the school picks another wait (issue 859).
UPDATE "school" SET "memo_settings" = "memo_settings" || '{"changeWait":10}'::jsonb;
