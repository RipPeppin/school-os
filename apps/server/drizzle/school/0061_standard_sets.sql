CREATE TABLE "standard" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"set_id" text NOT NULL,
	"source_id" text NOT NULL,
	"code" text,
	"text" text NOT NULL,
	"subject" text,
	"grades" integer[] NOT NULL,
	"type" text,
	"parent_id" text,
	"position" integer NOT NULL,
	"retired" boolean DEFAULT false NOT NULL,
	CONSTRAINT "standard_set_id_source_id_unique" UNIQUE("set_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "standard_set" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"title" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text,
	"url" text,
	"notice" text,
	"active" boolean DEFAULT true NOT NULL,
	"imported_at" timestamp with time zone NOT NULL,
	CONSTRAINT "standard_set_source_id_unique" UNIQUE("source_id")
);
--> statement-breakpoint
ALTER TABLE "standard" ADD CONSTRAINT "standard_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard" ADD CONSTRAINT "standard_set_id_standard_set_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."standard_set"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard" ADD CONSTRAINT "standard_parent_id_standard_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."standard"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_set" ADD CONSTRAINT "standard_set_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;