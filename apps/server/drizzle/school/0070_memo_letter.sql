-- school-os:allow-destructive the memo no longer sorts its parts by category (issue 856); each part keeps its heading, words, audience and status.
ALTER TABLE "memo_item" ADD COLUMN "when" jsonb;--> statement-breakpoint
ALTER TABLE "memo_item" ADD COLUMN "button" text;--> statement-breakpoint
ALTER TABLE "memo_item" DROP COLUMN "category";--> statement-breakpoint
-- A school or grade part reached "families", parents and students alike; say so.
UPDATE "memo_item" SET "audience" = "audience" || '{"to":"both"}'::jsonb WHERE "audience"->>'scope' IN ('school', 'grade');
