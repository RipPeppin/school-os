-- school-os:allow-destructive The index on standard.parent_id blocks only curriculum imports, for the moment it takes on at most tens of thousands of rows. No records are removed.
ALTER TABLE "line_item" ADD COLUMN "standard_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "unit" ADD COLUMN "standard_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX "standard_parent_id_index" ON "standard" USING btree ("parent_id");--> statement-breakpoint
-- A save that changes only the standards counts too (0062_record_revision.sql, src/versions.ts).
CREATE OR REPLACE TRIGGER "unit_revision" BEFORE UPDATE ON "unit" FOR EACH ROW
WHEN ((OLD.title, OLD.hidden, OLD.items, OLD.standard_ids) IS DISTINCT FROM (NEW.title, NEW.hidden, NEW.items, NEW.standard_ids))
EXECUTE FUNCTION "raise_revision"();--> statement-breakpoint
CREATE OR REPLACE TRIGGER "line_item_revision" BEFORE UPDATE ON "line_item" FOR EACH ROW
WHEN ((OLD.category_id, OLD.title, OLD.kind, OLD.description, OLD.assigned_at, OLD.due_at, OLD.points_possible, OLD.submission, OLD.attachments, OLD.standard_ids)
  IS DISTINCT FROM (NEW.category_id, NEW.title, NEW.kind, NEW.description, NEW.assigned_at, NEW.due_at, NEW.points_possible, NEW.submission, NEW.attachments, NEW.standard_ids))
EXECUTE FUNCTION "raise_revision"();
