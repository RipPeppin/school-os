ALTER TABLE "notice" ADD COLUMN "queued_at" timestamp with time zone;--> statement-breakpoint
-- Notices from before the outbox were queued when stored: never send them again.
UPDATE "notice" SET "queued_at" = "created_at";--> statement-breakpoint
CREATE INDEX "notice_unqueued_idx" ON "notice" USING btree ("created_at") WHERE "notice"."queued_at" is null;
