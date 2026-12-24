CREATE TABLE "student_leaving" (
	"student_id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"reason" text,
	"cancelled" jsonb NOT NULL,
	"undo" jsonb
);
--> statement-breakpoint
ALTER TABLE "student_leaving" ADD CONSTRAINT "student_leaving_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_leaving" ADD CONSTRAINT "student_leaving_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;