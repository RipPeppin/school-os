ALTER TABLE "category" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "grade_categories" jsonb DEFAULT '[{"name":"Homework","weight":0.3},{"name":"Quizzes","weight":0.3},{"name":"Tests","weight":0.4}]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "teachers_change_categories" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- A class with no category could take no assignment and no imported grade (issue 861), so each gets the
-- school's list. A class with any category keeps exactly what it has.
INSERT INTO "category" ("id", "school_id", "section_id", "name", "weight", "position")
SELECT 'category-' || gen_random_uuid(), "section"."school_id", "section"."id", "c"."value"->>'name', ("c"."value"->>'weight')::double precision, "c"."n" - 1
FROM "section"
JOIN "school" ON "school"."id" = "section"."school_id"
CROSS JOIN LATERAL jsonb_array_elements("school"."grade_categories") WITH ORDINALITY AS "c"("value", "n")
WHERE NOT EXISTS (SELECT 1 FROM "category" WHERE "category"."section_id" = "section"."id");
