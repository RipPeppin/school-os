-- Final grades saved for a grading period the school does not have (issue 524): no screen shows them.
-- Delete them so the foreign key can be added.
DELETE FROM "final_grade" WHERE "grading_period_id" NOT IN (SELECT "id" FROM "grading_period");--> statement-breakpoint
ALTER TABLE "final_grade" ADD CONSTRAINT "final_grade_grading_period_id_grading_period_id_fk" FOREIGN KEY ("grading_period_id") REFERENCES "public"."grading_period"("id") ON DELETE no action ON UPDATE no action;