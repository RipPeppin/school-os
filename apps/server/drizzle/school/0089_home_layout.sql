CREATE TABLE "home_layout" (
	"person_id" text NOT NULL,
	"home" text NOT NULL,
	"layout" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "home_layout_person_id_home_pk" PRIMARY KEY("person_id","home")
);
--> statement-breakpoint
ALTER TABLE "home_layout" ADD CONSTRAINT "home_layout_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;