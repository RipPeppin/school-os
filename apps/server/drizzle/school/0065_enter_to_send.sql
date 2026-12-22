ALTER TABLE "person" ADD COLUMN "enter_to_send" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- The choice moves from Staff Hub to the person (issue 747): keep it for those who turned it off.
UPDATE "person" SET "enter_to_send" = false
WHERE "id" IN (SELECT "person_id" FROM "hub_profile" WHERE "preferences"->>'enterToSend' = 'false');
