-- school-os:allow-destructive The new indexes briefly block writes to names only, one school at a time during upgrade. The receipt columns use a constant default. No records are removed.
-- Keep this in step with searchKey. Decompose accents before folding the shared Hub variants.
CREATE FUNCTION search_norm(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN btrim(regexp_replace(translate(hub_norm(regexp_replace(normalize($1, NFD),
    U&'[\0300-\036f\0610-\061a\064b-\065f\0670\06d6-\06ed]', '', 'g')), 'ة', 'ه'),
    '[[:space:]]+', ' ', 'g'));--> statement-breakpoint
CREATE TABLE "name_alias" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"name" text NOT NULL,
	"script" text NOT NULL,
	"person_id" text,
	"section_id" text,
	"student_group_id" text,
	"staff_group_id" text,
	"added_by" text NOT NULL,
	"added_at" text NOT NULL,
	"approved_by" text,
	"approved_at" text,
	"revoked_by" text,
	"revoked_at" text,
	CONSTRAINT "alias_one_target" CHECK (num_nonnulls("name_alias"."person_id","name_alias"."section_id","name_alias"."student_group_id","name_alias"."staff_group_id")=1)
);
--> statement-breakpoint
ALTER TABLE "hub_resolution" ADD COLUMN "receipts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "hub_topic" ADD COLUMN "receipts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_student_group_id_student_group_id_fk" FOREIGN KEY ("student_group_id") REFERENCES "public"."student_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_staff_group_id_staff_group_id_fk" FOREIGN KEY ("staff_group_id") REFERENCES "public"."staff_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_added_by_person_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_approved_by_person_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "name_alias" ADD CONSTRAINT "name_alias_revoked_by_person_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alias_search_name" ON "name_alias" USING gin (search_norm("name") extensions.gin_trgm_ops) WHERE "name_alias"."approved_at" is not null and "name_alias"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "person_search_name" ON "person" USING gin (search_norm("given_name" || ' ' || "family_name" || ' ' || coalesce("arabic_name", '')) extensions.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "section_search_name" ON "section" USING gin (search_norm("course_name") extensions.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "staff_group_search_name" ON "staff_group" USING gin (search_norm("name") extensions.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "student_group_search_name" ON "student_group" USING gin (search_norm("name") extensions.gin_trgm_ops);
