ALTER TABLE "hub_state" ADD COLUMN "kept_seqs" integer[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "hub_state" ADD COLUMN "kept_after" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Upgrade (issue 848): what someone had already read, more than two weeks ago, does not all start
-- waiting in Needs you at once. Unread messages are left alone, and nothing is deleted.
UPDATE "hub_state" SET "done_seq" = greatest("hub_state"."done_seq", "old"."seq")
FROM (
  SELECT "st"."person_id", "st"."topic_id", max("x"."seq") AS "seq"
  FROM "hub_state" "st"
  JOIN "hub_message" "x" ON "x"."topic_id" = "st"."topic_id" AND "x"."seq" <= "st"."read_seq"
  WHERE "x"."sent_at"::timestamptz < now() - interval '14 days'
  GROUP BY "st"."person_id", "st"."topic_id"
) "old"
WHERE "hub_state"."person_id" = "old"."person_id" AND "hub_state"."topic_id" = "old"."topic_id";
