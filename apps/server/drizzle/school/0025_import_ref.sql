CREATE TABLE "import_ref" (
	"school_id" text NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"record_id" text NOT NULL,
	CONSTRAINT "import_ref_kind_source_source_id_pk" PRIMARY KEY("kind","source","source_id")
);
--> statement-breakpoint
ALTER TABLE "import_ref" ADD CONSTRAINT "import_ref_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;