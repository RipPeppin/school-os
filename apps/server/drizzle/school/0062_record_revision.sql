ALTER TABLE "line_item" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "unit" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Counts the changes to what the unit editor and the assignment form save (issue 739), whoever
-- writes them. The columns are those of unitForm and lineItemForm in src/versions.ts; a test compares them.
CREATE FUNCTION "raise_revision"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.revision := OLD.revision + 1; RETURN NEW; END $$;--> statement-breakpoint
CREATE TRIGGER "unit_revision" BEFORE UPDATE ON "unit" FOR EACH ROW
WHEN ((OLD.title, OLD.hidden, OLD.items) IS DISTINCT FROM (NEW.title, NEW.hidden, NEW.items))
EXECUTE FUNCTION "raise_revision"();--> statement-breakpoint
CREATE TRIGGER "line_item_revision" BEFORE UPDATE ON "line_item" FOR EACH ROW
WHEN ((OLD.category_id, OLD.title, OLD.kind, OLD.description, OLD.assigned_at, OLD.due_at, OLD.points_possible, OLD.submission, OLD.attachments)
  IS DISTINCT FROM (NEW.category_id, NEW.title, NEW.kind, NEW.description, NEW.assigned_at, NEW.due_at, NEW.points_possible, NEW.submission, NEW.attachments))
EXECUTE FUNCTION "raise_revision"();
