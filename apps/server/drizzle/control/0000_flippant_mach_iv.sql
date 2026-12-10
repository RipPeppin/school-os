CREATE TABLE "school" (
	"id" text PRIMARY KEY NOT NULL,
	"hostname" text NOT NULL,
	"database_url" text NOT NULL,
	CONSTRAINT "school_hostname_unique" UNIQUE("hostname")
);
