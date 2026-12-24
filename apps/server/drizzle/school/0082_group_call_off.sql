CREATE TABLE "group_call_off" (
	"group_id" text NOT NULL,
	"change_id" text NOT NULL,
	"school_id" text NOT NULL,
	"date" text NOT NULL,
	"reason" text,
	"told" jsonb NOT NULL,
	"put_back_at" timestamp with time zone,
	CONSTRAINT "group_call_off_group_id_change_id_pk" PRIMARY KEY("group_id","change_id")
);
--> statement-breakpoint
ALTER TABLE "group_call_off" ADD CONSTRAINT "group_call_off_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_call_off_group_id_date_index" ON "group_call_off" USING btree ("group_id","date") WHERE "group_call_off"."put_back_at" is null;