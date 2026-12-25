CREATE TABLE "drill" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"kind" text NOT NULL,
	"held_on" date NOT NULL,
	"starts_at" text NOT NULL,
	"led_by" text NOT NULL,
	"minutes" integer NOT NULL,
	"notes" text NOT NULL,
	"recorded_by_id" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "drill_minutes" CHECK ("drill"."minutes" between 1 and 600)
);
--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "drill_kinds" text[] DEFAULT '{"fire","lockdown","weather","training"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "drill" ADD CONSTRAINT "drill_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drill" ADD CONSTRAINT "drill_recorded_by_id_person_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "drill_held_on_index" ON "drill" USING btree ("held_on");