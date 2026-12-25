-- school-os:allow-destructive The Staff Hub tables are new in this release (0052, not deployed yet), so these indexes build on empty tables; the person index covers at most a few thousand rows.
-- pg_trgm lives in its own schema: a restore renames public and migrates a fresh one,
-- which must find the extension's operator classes where it left them.
CREATE SCHEMA IF NOT EXISTS extensions;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;--> statement-breakpoint
-- The same folding as the app's search: Arabic letter variants, no tatweel or harakat, lower case.
CREATE FUNCTION hub_norm(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN lower(translate($1, 'أإآٱىيـًٌٍَُِّْ', 'اااايي'));--> statement-breakpoint
-- Letters and digits only, words run together. A phrase match in to_tsvector('simple') is always
-- a substring of this, so it can prefilter phrase search through a trigram index; with no spaces,
-- pg_trgm (which splits on them) keeps trigrams across word boundaries, so word order narrows too.
CREATE FUNCTION hub_phrase_norm(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN regexp_replace(lower(translate($1, 'أإآٱىيـًٌٍَُِّْ', 'اااايي')), '[^[:alnum:]]+', '', 'g');--> statement-breakpoint
-- Only what people see: poll question and options, file names and captions. Never storage keys
-- or the poll's electorate.
CREATE FUNCTION hub_media_text(files jsonb, poll jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
BEGIN
  RETURN concat_ws(E'\n',
    poll->>'question',
    (SELECT string_agg(o, E'\n') FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(poll->'options') = 'array' THEN poll->'options' ELSE '[]'::jsonb END) o),
    (SELECT string_agg(concat_ws(E'\n', f->>'name', f->>'caption'), E'\n') FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(files) = 'array' THEN files ELSE '[]'::jsonb END) f));
END $$;--> statement-breakpoint
-- Raised by every change to who is staff, their roles, groups, classes, channels, Staff Hub
-- settings or preferences, so a cached roster is checked with one read. The triggers write no
-- rows (a restore loads tables in any order with them on). The shared lock lets a reader see
-- that a change is still uncommitted and not cache a roster built before it.
CREATE SEQUENCE hub_roster_seq;--> statement-breakpoint
CREATE FUNCTION bump_hub_roster() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(398, 2);
  PERFORM nextval('hub_roster_seq');
  RETURN NULL;
END $$;--> statement-breakpoint
-- The roster's version, and whether no roster change is in flight, so a roster built now may be kept.
-- A transaction that has written may hold its own uncommitted change, so it never counts as settled.
CREATE FUNCTION hub_roster_stamp(OUT version text, OUT settled boolean) LANGUAGE plpgsql AS $$
BEGIN
  settled := false;
  IF pg_current_xact_id_if_assigned() IS NULL THEN
    settled := pg_try_advisory_lock(398, 2);
  END IF;
  SELECT concat_ws(':', current_database(), 'hub_roster_seq'::regclass::oid, s.last_value, s.is_called)
    INTO version FROM hub_roster_seq s;
  IF settled THEN
    PERFORM pg_advisory_unlock(398, 2);
  END IF;
END $$;--> statement-breakpoint
CREATE TRIGGER hub_roster_person AFTER INSERT OR UPDATE OR DELETE ON person FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_school AFTER INSERT OR UPDATE OR DELETE ON school FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_staff_role AFTER INSERT OR UPDATE OR DELETE ON staff_role FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_role_grant AFTER INSERT OR UPDATE OR DELETE ON role_grant FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_staff_group AFTER INSERT OR UPDATE OR DELETE ON staff_group FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_section_member AFTER INSERT OR UPDATE OR DELETE ON section_member FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_section AFTER INSERT OR UPDATE OR DELETE ON section FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_hub_channel AFTER INSERT OR UPDATE OR DELETE ON hub_channel FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_hub_policy AFTER INSERT OR UPDATE OR DELETE ON hub_policy FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
-- Change counters in hub_profile.version must not invalidate the roster: only preferences count.
-- Row triggers, because an upsert fires statement-level INSERT triggers even when every row conflicts.
CREATE TRIGGER hub_roster_profile_insert AFTER INSERT ON hub_profile FOR EACH ROW WHEN (NEW.preferences IS NOT NULL) EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_profile_update AFTER UPDATE OF preferences ON hub_profile FOR EACH ROW WHEN (OLD.preferences IS DISTINCT FROM NEW.preferences) EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TRIGGER hub_roster_profile_delete AFTER DELETE ON hub_profile FOR EACH STATEMENT EXECUTE FUNCTION bump_hub_roster();--> statement-breakpoint
CREATE TABLE "hub_channel_version" (
	"channel_id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
DROP INDEX "hub_message_topic_id_seq_index";--> statement-breakpoint
ALTER TABLE "hub_topic" ADD COLUMN "last_sender_id" text;--> statement-breakpoint
CREATE INDEX "hub_message_topic_seq_cov" ON "hub_message" USING btree ("topic_id","seq" DESC NULLS LAST,"sender_id","deleted","forwarded_from");--> statement-breakpoint
CREATE INDEX "hub_message_phrase_trgm" ON "hub_message" USING gin (hub_phrase_norm("body") extensions.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "hub_message_media_trgm" ON "hub_message" USING gin (hub_norm(hub_media_text("files", "poll")) extensions.gin_trgm_ops) WHERE jsonb_array_length("hub_message"."files")>0 or "hub_message"."poll" is not null;--> statement-breakpoint
CREATE INDEX "hub_resolution_summary_trgm" ON "hub_resolution" USING gin (hub_norm("summary") extensions.gin_trgm_ops) WHERE "hub_resolution"."summary" is not null;--> statement-breakpoint
CREATE INDEX "hub_state_person_pinned" ON "hub_state" USING btree ("person_id","topic_id") WHERE "hub_state"."pinned";--> statement-breakpoint
CREATE INDEX "hub_state_topic_following" ON "hub_state" USING btree ("topic_id","person_id") WHERE "hub_state"."following";--> statement-breakpoint
CREATE INDEX "hub_topic_active_pin_seq" ON "hub_topic" USING btree ("pinned" DESC NULLS LAST,"last_seq" DESC NULLS LAST) WHERE "hub_topic"."merged_into" is null;--> statement-breakpoint
CREATE INDEX "hub_topic_active_channel_seq" ON "hub_topic" USING btree ("channel_id","last_seq" DESC NULLS LAST) WHERE "hub_topic"."merged_into" is null;--> statement-breakpoint
CREATE INDEX "hub_topic_search_trgm" ON "hub_topic" USING gin (hub_norm("title" || ' ' || coalesce("summary", '')) extensions.gin_trgm_ops) WHERE "hub_topic"."merged_into" is null;--> statement-breakpoint
CREATE INDEX "person_active_staff" ON "person" USING btree ("given_name","family_name","id") WHERE not "person"."disabled";
--> statement-breakpoint
UPDATE "hub_topic" h SET "last_sender_id" = m."sender_id" FROM "hub_message" m
  WHERE m."topic_id" = h."id" AND m."seq" = h."last_seq" AND NOT m."deleted" AND m."forwarded_from" IS NULL;
