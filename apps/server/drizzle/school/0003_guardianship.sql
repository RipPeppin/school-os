CREATE TABLE "guardianship" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"guardian_id" text NOT NULL,
	"student_id" text NOT NULL,
	"sees_grades" boolean NOT NULL,
	"receives_notices" boolean NOT NULL,
	"can_pick_up" boolean NOT NULL,
	"separate_household" boolean NOT NULL,
	"custody_note" text,
	CONSTRAINT "guardianship_guardian_id_student_id_unique" UNIQUE("guardian_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "guardianship" ADD CONSTRAINT "guardianship_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardianship" ADD CONSTRAINT "guardianship_guardian_id_person_id_fk" FOREIGN KEY ("guardian_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardianship" ADD CONSTRAINT "guardianship_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guardianship_student_id_index" ON "guardianship" USING btree ("student_id");