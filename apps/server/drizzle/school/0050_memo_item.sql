CREATE TABLE "memo_item" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"week_of" text NOT NULL,
	"author_id" text NOT NULL,
	"heading" text NOT NULL,
	"body" text NOT NULL,
	"category" text NOT NULL,
	"audience" jsonb NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"created_at" text NOT NULL,
	"edited_at" text
);
--> statement-breakpoint
ALTER TABLE "memo_item" ADD CONSTRAINT "memo_item_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memo_item" ADD CONSTRAINT "memo_item_author_id_person_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memo_item_week_of_index" ON "memo_item" USING btree ("week_of");