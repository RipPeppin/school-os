CREATE TABLE "no_school_contact" (
	"guardian_id" text NOT NULL,
	"student_id" text NOT NULL,
	"school_id" text NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "no_school_contact_guardian_id_student_id_pk" PRIMARY KEY("guardian_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "message_thread" ADD COLUMN "children_known" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "no_school_contact" ADD CONSTRAINT "no_school_contact_guardian_id_person_id_fk" FOREIGN KEY ("guardian_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "no_school_contact" ADD CONSTRAINT "no_school_contact_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "no_school_contact" ADD CONSTRAINT "no_school_contact_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "no_school_contact_student_id_index" ON "no_school_contact" USING btree ("student_id");--> statement-breakpoint
-- Only a conversation made since 0078 names more than one child, and it names them all.
UPDATE "message_thread" SET "children_known" = true WHERE "other_student_ids" <> '{}';--> statement-breakpoint
-- The Office role may set it, as a new school's does (issue 789), unless the school changed what Office is.
UPDATE "staff_role" SET "abilities" = array_append("abilities", 'setNoContact')
WHERE "id" = 'role-office' AND "name" = 'Office' AND 'managePeople' = ANY("abilities") AND NOT 'setNoContact' = ANY("abilities");
