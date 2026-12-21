ALTER TABLE "school" ALTER COLUMN "survey_rules" SET DEFAULT '{"youngestGrade":null,"minGroup":5,"namedStudents":false}'::jsonb;--> statement-breakpoint
ALTER TABLE "survey" ADD COLUMN "named" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_response" ADD COLUMN "person_id" text;--> statement-breakpoint
ALTER TABLE "survey_response" ADD CONSTRAINT "survey_response_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;