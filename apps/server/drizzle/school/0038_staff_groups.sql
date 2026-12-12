CREATE TABLE "staff_group" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"name" text NOT NULL,
	"members" jsonb NOT NULL,
	"roles" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_group" ADD CONSTRAINT "staff_group_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_group_name_unique" ON "staff_group" USING btree (lower("name"));