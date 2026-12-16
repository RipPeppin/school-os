CREATE TABLE "lunch_option" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"starts_on" date NOT NULL,
	"date" date NOT NULL,
	"name" text NOT NULL,
	"caterer" text DEFAULT '' NOT NULL,
	"price_cents" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lunch_order" (
	"person_id" text NOT NULL,
	"date" date NOT NULL,
	"school_id" text NOT NULL,
	"option_id" text NOT NULL,
	"ordered_by" text NOT NULL,
	CONSTRAINT "lunch_order_person_id_date_pk" PRIMARY KEY("person_id","date")
);
--> statement-breakpoint
CREATE TABLE "lunch_settings" (
	"school_id" text PRIMARY KEY NOT NULL,
	"orderers" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lunch_week" (
	"starts_on" date PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"deadline" text NOT NULL,
	"reopen_until" text
);
--> statement-breakpoint
ALTER TABLE "lunch_option" ADD CONSTRAINT "lunch_option_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lunch_option" ADD CONSTRAINT "lunch_option_starts_on_lunch_week_starts_on_fk" FOREIGN KEY ("starts_on") REFERENCES "public"."lunch_week"("starts_on") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lunch_order" ADD CONSTRAINT "lunch_order_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lunch_order" ADD CONSTRAINT "lunch_order_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lunch_order" ADD CONSTRAINT "lunch_order_option_id_lunch_option_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."lunch_option"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lunch_order" ADD CONSTRAINT "lunch_order_ordered_by_person_id_fk" FOREIGN KEY ("ordered_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lunch_settings" ADD CONSTRAINT "lunch_settings_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lunch_week" ADD CONSTRAINT "lunch_week_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lunch_option_starts_on_index" ON "lunch_option" USING btree ("starts_on");--> statement-breakpoint
CREATE INDEX "lunch_order_option_id_index" ON "lunch_order" USING btree ("option_id");--> statement-breakpoint
-- The Office role sets lunch menus and sees orders (issue 487), unless the school changed it.
UPDATE "staff_role" SET "abilities" = array_append("abilities", 'manageLunch')
WHERE "id" = 'role-office' AND "name" = 'Office' AND NOT 'manageLunch' = ANY("abilities");
