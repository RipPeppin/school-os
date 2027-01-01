CREATE TABLE "trip_reply" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trip_reply_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"school_id" text NOT NULL,
	"slip_id" text NOT NULL,
	"revision" integer NOT NULL,
	"child_id" text NOT NULL,
	"guardian_id" text NOT NULL,
	"allow" boolean NOT NULL,
	"signature" text NOT NULL,
	"details" jsonb NOT NULL,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trip_slip" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"section_id" text NOT NULL,
	"author_id" text NOT NULL,
	"details" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "require_all_guardians" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_reply" ADD CONSTRAINT "trip_reply_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_reply" ADD CONSTRAINT "trip_reply_slip_id_trip_slip_id_fk" FOREIGN KEY ("slip_id") REFERENCES "public"."trip_slip"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_reply" ADD CONSTRAINT "trip_reply_child_id_person_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_reply" ADD CONSTRAINT "trip_reply_guardian_id_person_id_fk" FOREIGN KEY ("guardian_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_slip" ADD CONSTRAINT "trip_slip_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_slip" ADD CONSTRAINT "trip_slip_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_slip" ADD CONSTRAINT "trip_slip_author_id_person_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_reply_slip_id_revision_child_id_guardian_id_id_index" ON "trip_reply" USING btree ("slip_id","revision","child_id","guardian_id","id");--> statement-breakpoint
CREATE INDEX "trip_slip_section_id_index" ON "trip_slip" USING btree ("section_id");