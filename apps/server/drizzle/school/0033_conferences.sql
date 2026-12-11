CREATE TABLE "conference_slot" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"teacher_id" text NOT NULL,
	"starts_at" text NOT NULL,
	"ends_at" text NOT NULL,
	"student_id" text,
	CONSTRAINT "conference_slot_times" CHECK ("conference_slot"."starts_at" < "conference_slot"."ends_at")
);
--> statement-breakpoint
ALTER TABLE "conference_slot" ADD CONSTRAINT "conference_slot_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_slot" ADD CONSTRAINT "conference_slot_teacher_id_person_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_slot" ADD CONSTRAINT "conference_slot_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conference_slot_teacher_id_starts_at_index" ON "conference_slot" USING btree ("teacher_id","starts_at");--> statement-breakpoint
CREATE INDEX "conference_slot_student_id_index" ON "conference_slot" USING btree ("student_id");