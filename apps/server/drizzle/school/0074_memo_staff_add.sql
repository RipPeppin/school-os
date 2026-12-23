ALTER TABLE "school" ALTER COLUMN "memo_settings" SET DEFAULT '{"auto":true,"day":5,"time":"16:00","addByDay":4,"addByTime":"15:00","check":true,"allStaff":true,"skipNoSchool":true}'::jsonb;--> statement-breakpoint
ALTER TABLE "memo_item" ADD COLUMN "removed_at" text;--> statement-breakpoint
ALTER TABLE "memo_item" ADD COLUMN "undo" jsonb;--> statement-breakpoint
-- A school that made a role to add memo items chose its people, and keeps that choice: no starter
-- role has the ability, so only a school's own role can (Principal allows everything and lists
-- nothing). A school with no such role gets the new default, all staff.
UPDATE "school" SET "memo_settings" = "memo_settings" || jsonb_build_object('allStaff', NOT EXISTS (SELECT 1 FROM "staff_role" WHERE NOT "full" AND 'contributeToMemo' = ANY("abilities")));
