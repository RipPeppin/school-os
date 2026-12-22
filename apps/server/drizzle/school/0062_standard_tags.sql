-- school-os:allow-destructive The index on standard.parent_id blocks only curriculum imports, for the moment it takes on at most tens of thousands of rows. The table standard_tag is new. No records are removed.
CREATE TABLE "standard_tag" (
	"school_id" text NOT NULL,
	"standard_id" text NOT NULL,
	"unit_id" text,
	"line_item_id" text,
	CONSTRAINT "standard_tag_unit_id_standard_id_unique" UNIQUE("unit_id","standard_id"),
	CONSTRAINT "standard_tag_line_item_id_standard_id_unique" UNIQUE("line_item_id","standard_id"),
	CONSTRAINT "standard_tag_one_target" CHECK (num_nonnulls("standard_tag"."unit_id", "standard_tag"."line_item_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "standard_tag" ADD CONSTRAINT "standard_tag_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_tag" ADD CONSTRAINT "standard_tag_standard_id_standard_id_fk" FOREIGN KEY ("standard_id") REFERENCES "public"."standard"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_tag" ADD CONSTRAINT "standard_tag_unit_id_unit_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."unit"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_tag" ADD CONSTRAINT "standard_tag_line_item_id_line_item_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "standard_tag_standard_id_index" ON "standard_tag" USING btree ("standard_id");--> statement-breakpoint
CREATE INDEX "standard_parent_id_index" ON "standard" USING btree ("parent_id");