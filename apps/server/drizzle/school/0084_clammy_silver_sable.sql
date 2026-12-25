CREATE TABLE "deleted_calendar_event" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"event" jsonb NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deleted_calendar_event" ADD CONSTRAINT "deleted_calendar_event_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;