CREATE TABLE "memo_week" (
	"week_of" text PRIMARY KEY NOT NULL,
	"outcome" text,
	"at" text,
	"reminded" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "memo_item" ADD COLUMN "moved_from" text;--> statement-breakpoint
ALTER TABLE "memo_item" ADD COLUMN "writer_told" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- A school already here sends its memo by hand, so sending by itself starts off for it (no memo goes
-- out as a surprise) and on for schools added from now on.
ALTER TABLE "school" ADD COLUMN "memo_settings" jsonb DEFAULT '{"auto":false,"day":5,"time":"16:00","addByDay":4,"addByTime":"15:00","check":true,"skipNoSchool":true}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "school" ALTER COLUMN "memo_settings" SET DEFAULT '{"auto":true,"day":5,"time":"16:00","addByDay":4,"addByTime":"15:00","check":true,"skipNoSchool":true}'::jsonb;