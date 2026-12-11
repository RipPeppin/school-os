CREATE TABLE "quiz" (
	"line_item_id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"questions" jsonb NOT NULL,
	"attempts" integer NOT NULL,
	"time_limit" integer,
	"shuffle" boolean NOT NULL,
	"one_at_a_time" boolean NOT NULL,
	"access_code" text,
	"accommodations" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quiz_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"line_item_id" text NOT NULL,
	"student_id" text NOT NULL,
	"place" integer NOT NULL,
	"questions" jsonb NOT NULL,
	"layout" jsonb NOT NULL,
	"time_limit" integer,
	"started_at" text NOT NULL,
	"started" timestamp with time zone NOT NULL,
	"submitted_at" text,
	"answers" jsonb NOT NULL,
	"score" double precision,
	"right" jsonb NOT NULL,
	"points" jsonb NOT NULL,
	"late" boolean NOT NULL,
	"log" jsonb NOT NULL,
	"log_dropped" integer NOT NULL,
	"log_ids" jsonb NOT NULL,
	CONSTRAINT "quiz_attempt_line_item_id_student_id_place_unique" UNIQUE("line_item_id","student_id","place")
);
--> statement-breakpoint
CREATE TABLE "quiz_score" (
	"line_item_id" text NOT NULL,
	"student_id" text NOT NULL,
	"school_id" text NOT NULL,
	"score" double precision NOT NULL,
	CONSTRAINT "quiz_score_line_item_id_student_id_pk" PRIMARY KEY("line_item_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "quiz" ADD CONSTRAINT "quiz_line_item_id_line_item_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz" ADD CONSTRAINT "quiz_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempt" ADD CONSTRAINT "quiz_attempt_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempt" ADD CONSTRAINT "quiz_attempt_line_item_id_quiz_line_item_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."quiz"("line_item_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempt" ADD CONSTRAINT "quiz_attempt_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_score" ADD CONSTRAINT "quiz_score_line_item_id_quiz_line_item_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."quiz"("line_item_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_score" ADD CONSTRAINT "quiz_score_student_id_person_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_score" ADD CONSTRAINT "quiz_score_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;