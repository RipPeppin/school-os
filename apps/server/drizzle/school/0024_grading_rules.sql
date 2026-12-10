CREATE TABLE "grading_rules" (
	"school_id" text NOT NULL,
	"section_id" text PRIMARY KEY NOT NULL,
	"late_percent_per_day" double precision NOT NULL,
	"missing_percent" double precision NOT NULL,
	CONSTRAINT "grading_rules_percents_in_range" CHECK ("grading_rules"."late_percent_per_day" between 0 and 100 and "grading_rules"."missing_percent" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "category" ADD COLUMN "drop_lowest" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "grading_rules" ADD CONSTRAINT "grading_rules_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_rules" ADD CONSTRAINT "grading_rules_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category" ADD CONSTRAINT "category_drop_lowest_not_negative" CHECK ("category"."drop_lowest" >= 0);