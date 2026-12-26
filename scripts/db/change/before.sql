-- Before the file: take every table for this change alone, and copy it.

-- The announcements: one row for each line like "-- removes: codes.note".
CREATE TEMP TABLE change_announced ON COMMIT DROP AS
SELECT DISTINCT found[1] AS kind, found[2] AS target
  FROM regexp_matches(current_setting('change.text'),
                      '^-- (removes|removes rows|changes): ([a-z0-9_]+(?:\.[a-z0-9_]+)?)\s*$',
                      'gn') AS found;

-- It never waits for a table while it holds another one. So it cannot block the
-- app, and the app cannot block it.
DO $$
DECLARE
  give_up timestamptz := clock_timestamp() + current_setting('change.busy')::int * interval '1 second';
  t text;
BEGIN
  LOOP
    BEGIN
      FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1 LOOP
        EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE NOWAIT', t);
      END LOOP;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF clock_timestamp() > give_up THEN RAISE; END IF;
      PERFORM pg_sleep(0.1);
    END;
  END LOOP;
END $$;

CREATE TEMP TABLE change_structure_before ON COMMIT DROP AS TABLE change_structure;
CREATE TEMP TABLE change_columns_before ON COMMIT DROP AS TABLE change_columns;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT tbl, string_agg(format('%I::%s AS %1$I', col, type), ', ' ORDER BY n) AS cols
      FROM change_columns_before GROUP BY tbl
  LOOP
    EXECUTE format('CREATE TEMP TABLE %I ON COMMIT DROP AS SELECT %s FROM public.%I',
                   'before_' || t.tbl, t.cols, t.tbl);
  END LOOP;
END $$;
