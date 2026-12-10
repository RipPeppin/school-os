CREATE TABLE "due_date" (
	"school_id" text NOT NULL,
	"line_item_id" text NOT NULL,
	"student_id" text NOT NULL,
	"due_at" text NOT NULL,
	CONSTRAINT "due_date_line_item_id_student_id_pk" PRIMARY KEY("line_item_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_line_item_id_line_item_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_date" ADD CONSTRAINT "due_date_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;