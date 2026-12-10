CREATE TABLE "final_grade" (
	"school_id" text NOT NULL,
	"section_id" text NOT NULL,
	"student_id" text NOT NULL,
	"grading_period_id" text NOT NULL,
	"percent" double precision NOT NULL,
	CONSTRAINT "final_grade_section_id_student_id_grading_period_id_pk" PRIMARY KEY("section_id","student_id","grading_period_id"),
	CONSTRAINT "final_grade_percent_not_negative" CHECK ("final_grade"."percent" >= 0)
);
--> statement-breakpoint
ALTER TABLE "final_grade" ADD CONSTRAINT "final_grade_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_grade" ADD CONSTRAINT "final_grade_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_grade" ADD CONSTRAINT "final_grade_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;