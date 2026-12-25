CREATE TABLE "student_group" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"name" text NOT NULL,
	"kind_id" text NOT NULL,
	"owner_id" text NOT NULL,
	"student_ids" jsonb NOT NULL,
	"staff_ids" jsonb NOT NULL,
	"schedule" jsonb
);
--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "group_kinds" jsonb DEFAULT '[{"id":"support","name":"Support","private":true},{"id":"activity","name":"Activity","private":false},{"id":"programme","name":"Programme","private":false}]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "student_group" ADD CONSTRAINT "student_group_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_group" ADD CONSTRAINT "student_group_owner_id_person_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;