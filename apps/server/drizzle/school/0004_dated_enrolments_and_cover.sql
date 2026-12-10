CREATE TABLE "cover_grant" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"section_id" text NOT NULL,
	"teacher_id" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"granted_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "section_member" ADD COLUMN "starts_on" date;--> statement-breakpoint
ALTER TABLE "section_member" ADD COLUMN "ends_on" date;--> statement-breakpoint
ALTER TABLE "cover_grant" ADD CONSTRAINT "cover_grant_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cover_grant" ADD CONSTRAINT "cover_grant_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cover_grant" ADD CONSTRAINT "cover_grant_teacher_id_person_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cover_grant" ADD CONSTRAINT "cover_grant_granted_by_person_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cover_grant_teacher_id_starts_on_index" ON "cover_grant" USING btree ("teacher_id","starts_on");