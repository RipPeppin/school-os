-- One person can hold several roles, for example a teacher who is also a parent (issue 119).
ALTER TABLE "person" ADD COLUMN "roles" "role"[];--> statement-breakpoint
UPDATE "person" SET "roles" = ARRAY["role"];--> statement-breakpoint
ALTER TABLE "person" ALTER COLUMN "roles" SET NOT NULL;
