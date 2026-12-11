CREATE TABLE "discussion" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"section_id" text NOT NULL,
	"author_id" text NOT NULL,
	"title" text NOT NULL,
	"prompt" jsonb NOT NULL,
	"min_words" integer NOT NULL,
	"post_first" boolean NOT NULL,
	"assignment_id" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discussion_reply" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"discussion_id" text NOT NULL,
	"parent_id" text,
	"author_id" text NOT NULL,
	"body" jsonb NOT NULL,
	"attachments" jsonb NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_author_id_person_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_assignment_id_line_item_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."line_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_reply" ADD CONSTRAINT "discussion_reply_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_reply" ADD CONSTRAINT "discussion_reply_discussion_id_discussion_id_fk" FOREIGN KEY ("discussion_id") REFERENCES "public"."discussion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_reply" ADD CONSTRAINT "discussion_reply_parent_id_discussion_reply_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."discussion_reply"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_reply" ADD CONSTRAINT "discussion_reply_author_id_person_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discussion_section_id_created_at_index" ON "discussion" USING btree ("section_id","created_at");--> statement-breakpoint
CREATE INDEX "discussion_reply_discussion_id_created_at_index" ON "discussion_reply" USING btree ("discussion_id","created_at");