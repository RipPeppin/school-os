CREATE TABLE "drill_attendance" (
	"drill_id" text NOT NULL,
	"person_id" text NOT NULL,
	"present" boolean NOT NULL,
	"follow_up" text DEFAULT '' NOT NULL,
	"marked_by_id" text NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "drill_attendance_drill_id_person_id_pk" PRIMARY KEY("drill_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "school" ADD COLUMN "drill_self_mark" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "drill_attendance" ADD CONSTRAINT "drill_attendance_drill_id_drill_id_fk" FOREIGN KEY ("drill_id") REFERENCES "public"."drill"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drill_attendance" ADD CONSTRAINT "drill_attendance_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drill_attendance" ADD CONSTRAINT "drill_attendance_marked_by_id_person_id_fk" FOREIGN KEY ("marked_by_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;