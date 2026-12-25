CREATE TABLE "closed_grading_rules" (
	"school_id" text NOT NULL,
	"section_id" text NOT NULL,
	"grading_period_id" text NOT NULL,
	"rules" jsonb NOT NULL,
	CONSTRAINT "closed_grading_rules_section_id_grading_period_id_pk" PRIMARY KEY("section_id","grading_period_id")
);
--> statement-breakpoint
ALTER TABLE "closed_grading_rules" ADD CONSTRAINT "closed_grading_rules_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closed_grading_rules" ADD CONSTRAINT "closed_grading_rules_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closed_grading_rules" ADD CONSTRAINT "closed_grading_rules_grading_period_id_grading_period_id_fk" FOREIGN KEY ("grading_period_id") REFERENCES "public"."grading_period"("id") ON DELETE no action ON UPDATE no action;