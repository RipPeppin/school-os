CREATE TYPE "public"."admin_permission" AS ENUM('principal', 'office', 'billing');--> statement-breakpoint
CREATE TYPE "public"."language" AS ENUM('en', 'ar');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('parent', 'student', 'teacher', 'admin');--> statement-breakpoint
CREATE TABLE "dev_viewer" (
	"person_id" text PRIMARY KEY NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "family" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "family_member" (
	"family_id" text NOT NULL,
	"person_id" text NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "family_member_family_id_person_id_pk" PRIMARY KEY("family_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "grading_period" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"name" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "person" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"arabic_name" text,
	"arabic_given_name" text,
	"email" text,
	"phone" text,
	"role" "role" NOT NULL,
	"grade_level" integer,
	"permissions" "admin_permission"[] DEFAULT '{}' NOT NULL,
	"title" text,
	"language" "language"
);
--> statement-breakpoint
CREATE TABLE "school" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"short_name" text NOT NULL,
	"accent_hue" double precision NOT NULL,
	"time_zone" text NOT NULL,
	"score_scale" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "section" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"course_name" text NOT NULL,
	"subject" text NOT NULL,
	"grade_level" integer NOT NULL,
	"room" text NOT NULL,
	"starts_at" integer NOT NULL,
	"ends_at" integer NOT NULL,
	"days" integer[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "section_member" (
	"section_id" text NOT NULL,
	"person_id" text NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "section_member_section_id_person_id_pk" PRIMARY KEY("section_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "dev_viewer" ADD CONSTRAINT "dev_viewer_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family" ADD CONSTRAINT "family_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_member" ADD CONSTRAINT "family_member_family_id_family_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."family"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_member" ADD CONSTRAINT "family_member_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_period" ADD CONSTRAINT "grading_period_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section" ADD CONSTRAINT "section_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_member" ADD CONSTRAINT "section_member_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_member" ADD CONSTRAINT "section_member_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "family_member_person_id_index" ON "family_member" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "section_member_person_id_index" ON "section_member" USING btree ("person_id");