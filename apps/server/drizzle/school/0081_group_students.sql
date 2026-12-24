CREATE TABLE "deleted_group" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"group" jsonb NOT NULL,
	"aliases" jsonb NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_student_change" (
	"group_id" text NOT NULL,
	"student_id" text NOT NULL,
	"school_id" text NOT NULL,
	"change_id" text NOT NULL,
	"notify_at" timestamp with time zone,
	"told_at" timestamp with time zone,
	CONSTRAINT "group_student_change_group_id_student_id_pk" PRIMARY KEY("group_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "notice" ADD COLUMN "outside_title" text;--> statement-breakpoint
ALTER TABLE "notice" ADD COLUMN "outside_body" text;--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "group_runners_change" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "deleted_group" ADD CONSTRAINT "deleted_group_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_student_change" ADD CONSTRAINT "group_student_change_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_student_change" ADD CONSTRAINT "group_student_change_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_student_change_notify_at_index" ON "group_student_change" USING btree ("notify_at");