-- school-os:allow-destructive The new indexes briefly block writes to names and submissions, one school at a time during upgrade. The receipt columns use a constant default. No records are removed.
-- Keep this in step with searchKey. Decompose accents before folding the shared Hub variants.
CREATE FUNCTION search_norm(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN btrim(regexp_replace(translate(hub_norm(regexp_replace(normalize($1, NFD),
    U&'[\0300-\036f\0610-\061a\064b-\065f\0670\06d6-\06ed]', '', 'g')), 'ة٠١٢٣٤٥٦٧٨٩', 'ه0123456789'),
    '[[:space:]]+', ' ', 'g'));--> statement-breakpoint
-- A consonant key only for cross-script fallbacks. For example, سارة منصور and
-- Sara Mansour both give "sr mnsr". Exact recorded spellings always outrank this.
CREATE FUNCTION search_sounds(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    translate(replace(replace(replace(replace(replace(replace(search_norm($1),
      'kh','x'),'sh','c'),'gh','g'),'th','t'),'dh','d'),'ph','f'),
      'ابتثجحخدذرزسشصضطظعغفقكلمنهويءq','abttjhxddrzscsdtzagfkklmnhwyak'),
    'h\M','','g'),'[aeiouwy]','','g'), '([a-z])\1+', '\1','g'), '[^a-z0-9]+',' ','g'));--> statement-breakpoint
-- Use names only for the index. A search hit is still checked against the individual
-- file after the reader's access to the submission has been established.
CREATE FUNCTION attachment_names(jsonb) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN (SELECT string_agg(a->>'name',' ' ORDER BY i)
    FROM jsonb_array_elements($1) WITH ORDINALITY AS f(a,i) WHERE a->>'kind'='file');--> statement-breakpoint
CREATE INDEX "submission_search_names" ON "submission" USING gin (search_norm(attachment_names("attachments")) extensions.gin_trgm_ops) WHERE jsonb_array_length("submission"."attachments")>0;--> statement-breakpoint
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
CREATE INDEX "student_group_search_name" ON "student_group" USING gin (search_norm("name") extensions.gin_trgm_ops);--> statement-breakpoint
CREATE TABLE "file_text" (
	"key" text PRIMARY KEY NOT NULL,
	"content" text,
	"timeouts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "file_text_search" ON "file_text" USING gin (search_norm("content") extensions.gin_trgm_ops);
--> statement-breakpoint
-- Queue existing files too. A read still needs a live reference the viewer may open.
INSERT INTO file_text (key)
SELECT DISTINCT key FROM (
  SELECT key FROM hub_upload WHERE expired_at IS NULL
  UNION ALL SELECT a->>'key' FROM line_item, jsonb_array_elements(attachments) a
  UNION ALL SELECT a->>'key' FROM submission, jsonb_array_elements(attachments) a
  UNION ALL SELECT a->'attachment'->>'key' FROM unit, jsonb_array_elements(items) a
) AS existing WHERE key ~ '[.](pdf|txt|csv)$';--> statement-breakpoint
CREATE INDEX "person_search_sounds" ON "person" USING gin (search_sounds("given_name" || ' ' || "family_name" || ' ' || coalesce("arabic_name", '')) extensions.gin_trgm_ops);
