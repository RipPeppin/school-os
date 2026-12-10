CREATE TABLE "admin_run" (
	"key" text PRIMARY KEY NOT NULL,
	"command" text NOT NULL,
	"result" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
