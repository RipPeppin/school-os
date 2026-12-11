CREATE TABLE "rubric" (
	"line_item_id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"criteria" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rubric_picks" (
	"line_item_id" text NOT NULL,
	"student_id" text NOT NULL,
	"school_id" text NOT NULL,
	"picks" jsonb NOT NULL,
	CONSTRAINT "rubric_picks_line_item_id_student_id_pk" PRIMARY KEY("line_item_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "rubric" ADD CONSTRAINT "rubric_line_item_id_line_item_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric" ADD CONSTRAINT "rubric_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric_picks" ADD CONSTRAINT "rubric_picks_line_item_id_rubric_line_item_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."rubric"("line_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric_picks" ADD CONSTRAINT "rubric_picks_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric_picks" ADD CONSTRAINT "rubric_picks_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;