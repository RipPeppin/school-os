CREATE TABLE "staff_link" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"note" text,
	"group_id" text,
	"ends_on" date,
	"added_by_id" text NOT NULL,
	"added_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_link_pin" (
	"link_id" text NOT NULL,
	"person_id" text NOT NULL,
	CONSTRAINT "staff_link_pin_person_id_link_id_pk" PRIMARY KEY("person_id","link_id")
);
--> statement-breakpoint
ALTER TABLE "staff_link" ADD CONSTRAINT "staff_link_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_link" ADD CONSTRAINT "staff_link_group_id_staff_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."staff_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_link" ADD CONSTRAINT "staff_link_added_by_id_person_id_fk" FOREIGN KEY ("added_by_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_link_pin" ADD CONSTRAINT "staff_link_pin_link_id_staff_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."staff_link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_link_pin" ADD CONSTRAINT "staff_link_pin_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_link_ends_on_index" ON "staff_link" USING btree ("ends_on");--> statement-breakpoint
-- Office adds staff links, as a new school's Office role does (issue 486).
UPDATE "staff_role" SET "abilities" = array_append("abilities", 'shareLinks')
WHERE "id" = 'role-office' AND NOT 'shareLinks' = ANY("abilities");
