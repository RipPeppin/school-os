-- Reproduce #622 in a development PostgreSQL database. No school tables are read.
\set ON_ERROR_STOP on
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
SET LOCAL search_path = pg_temp, public, extensions;
SET LOCAL jit = off;

CREATE TEMP TABLE records (id integer PRIMARY KEY, body text, allowed boolean);
INSERT INTO records VALUES
  (1, 'mohammed منصور', true), (2, 'mohammad منصور', true),
  (3, 'grade 8 geometry', true), (4, 'take attendance', true),
  (5, 'field trip approval', true), (6, 'field trips postponed', true),
  (7, 'نور حسن', true), (8, 'staff rota', true),
  (9, 'field trip approval', false);
INSERT INTO records SELECT n, 'classroom ' || n || ' meeting notes', n % 3 <> 0
  FROM generate_series(10, 10000) n;
CREATE TEMP TABLE queries (q text, target int, phrase boolean);
INSERT INTO queries VALUES
  ('mohammed',1,false), ('mohammed منصور',1,false), ('mohamed',1,false),
  ('geomet',3,false), ('geomtry',3,false), ('attendance',4,false),
  ('field trip',5,true), ('نور حسن',7,false), ('staff rota',8,true);
CREATE TEMP TABLE timings (method text, q text, hit boolean, ms double precision);
ANALYZE records;
CREATE FUNCTION pg_temp.measure(method text, condition text, rank text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  item record;
  results integer[];
  started timestamptz;
BEGIN
  FOR i IN 1..21 LOOP
    FOR item IN SELECT * FROM queries LOOP
      started := clock_timestamp();
      EXECUTE 'SELECT array(SELECT id FROM records WHERE allowed AND (' ||
        condition || ') ORDER BY ' || rank || ', id LIMIT 10)'
        INTO results USING item.q, item.phrase;
      IF 9 = ANY(results) OR (i > 10 AND 8 = ANY(results)) THEN
        RAISE EXCEPTION 'hidden record in results';
      END IF;
      IF i > 1 THEN
        INSERT INTO timings VALUES (method, item.q,
          CASE WHEN item.target = 8 AND i > 10 THEN cardinality(results) = 0
               ELSE coalesce(results[1] = item.target, false) END,
          extract(epoch FROM clock_timestamp() - started) * 1000);
      END IF;
    END LOOP;
    IF i = 10 THEN UPDATE records SET allowed = false WHERE id = 8; END IF;
  END LOOP;
  UPDATE records SET allowed = true WHERE id = 8;
END $$;
SELECT pg_temp.measure('literal', 'body LIKE ''%'' || $1 || ''%''', 'length(body)');
CREATE INDEX phrase_idx ON records USING gin(to_tsvector('simple', body));
ANALYZE records;
SELECT pg_temp.measure('phrase', 'to_tsvector(''simple'',body) @@ phraseto_tsquery(''simple'', $1)', 'length(body)');
CREATE INDEX names_idx ON records USING gin(body gin_trgm_ops);
ANALYZE records;
SET LOCAL pg_trgm.word_similarity_threshold = 0.48;
SELECT pg_temp.measure('hybrid',
  'CASE WHEN $2 THEN to_tsvector(''simple'',body) @@ phraseto_tsquery(''simple'', $1)
        ELSE body LIKE ''%'' || $1 || ''%'' OR body %> $1 END',
  '(body LIKE ''%'' || $1 || ''%'') DESC, word_similarity($1, body) DESC, length(body)');
SELECT method, count(*) AS runs, count(*) FILTER (WHERE hit) AS correct,
  round(percentile_cont(0.95) WITHIN GROUP (ORDER BY ms)::numeric, 3) AS p95_ms,
  array_agg(DISTINCT q) FILTER (WHERE NOT hit) AS misses
  FROM timings GROUP BY method ORDER BY method;
SELECT pg_relation_size('records') AS heap_bytes, pg_relation_size('phrase_idx') AS phrase_bytes,
  pg_relation_size('names_idx') AS trigram_bytes;
ROLLBACK;
