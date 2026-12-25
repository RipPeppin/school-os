ALTER TABLE "drill" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "drill" ADD COLUMN "removed_by_id" text;--> statement-breakpoint
ALTER TABLE "drill" ADD CONSTRAINT "drill_removed_by_id_person_id_fk" FOREIGN KEY ("removed_by_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;