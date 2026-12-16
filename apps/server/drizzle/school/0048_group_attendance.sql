ALTER TABLE "attendance_mark" ADD COLUMN "group_id" text;--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "group_attendance" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "student_group" ADD COLUMN "takes_attendance" boolean DEFAULT false NOT NULL;