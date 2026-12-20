CREATE TABLE "file_text" (
	"key" text PRIMARY KEY NOT NULL,
	"content" text
);
--> statement-breakpoint
CREATE INDEX "file_text_search" ON "file_text" USING gin (search_norm("content") extensions.gin_trgm_ops);
--> statement-breakpoint
-- Queue existing files too. A read still needs a live reference the viewer may open.
INSERT INTO file_text (key)
SELECT DISTINCT key FROM (
  SELECT key FROM hub_upload WHERE expired_at IS NULL
  UNION ALL SELECT a->>'key' FROM line_item, jsonb_array_elements(attachments) a
  UNION ALL SELECT a->>'key' FROM submission, jsonb_array_elements(attachments) a
  UNION ALL SELECT a->'attachment'->>'key' FROM unit, jsonb_array_elements(items) a
) AS existing WHERE key ~ '[.](pdf|txt|csv)$';
