-- After the file: every old row must still be there, with the same values,
-- except what the file announces. The result goes into change_report.
CREATE TEMP TABLE change_report (
  n serial, label text NOT NULL, line text NOT NULL
) ON COMMIT DROP;

CREATE FUNCTION pg_temp.percent(part bigint, total bigint) RETURNS text
LANGUAGE sql AS $$
  SELECT CASE WHEN part = 0 THEN '0%'
              WHEN part = total THEN '100%'
              WHEN part * 100 < total THEN 'less than 1%'
              WHEN (total - part) * 100 < total THEN 'more than 99%'
              ELSE round(100.0 * part / total) || '%' END
$$;

CREATE FUNCTION pg_temp.announced(kind text, target text) RETURNS boolean
LANGUAGE sql AS $$
  SELECT EXISTS (SELECT FROM pg_temp.change_announced a
                  WHERE a.kind = $1 AND a.target = $2)
$$;

-- How many rows of the first list are not in the second one.
CREATE FUNCTION pg_temp.missing(cols text, a text, b text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  n bigint;
BEGIN
  EXECUTE format('SELECT count(*) FROM (SELECT %s FROM %s EXCEPT ALL SELECT %1$s FROM %3$s) x',
                 cols, a, b) INTO n;
  RETURN n;
END $$;

-- What is compared of a column. With a new type it must be the same in both types:
-- as whole numbers, 1 and 1.4 are the same. A char(n) adds spaces, which concat keeps.
CREATE FUNCTION pg_temp.compared(col text, old_type text, new_type text) RETURNS text
LANGUAGE sql AS $$
  SELECT format('%I::%s', col, old_type)
         || CASE WHEN new_type = 'pg_catalog.bpchar' THEN format(', pg_catalog.concat(%I)', col)
                 WHEN new_type <> old_type THEN format(', %I::%s', col, new_type)
                 ELSE '' END
$$;

-- An announcement must be true.
INSERT INTO change_report (label, line)
SELECT 'Stop', format('the file announces "%s: %s", but %s', kind, target,
         CASE WHEN known THEN 'it is still there'
              ELSE 'there is no such ' || CASE kind WHEN 'changes' THEN 'column'
                WHEN 'removes rows' THEN 'table' ELSE 'table or column' END END)
  FROM (SELECT kind, target,
               kind <> 'changes' AND target IN (SELECT tbl FROM change_columns_before)
               OR kind <> 'removes rows' AND target IN (SELECT tbl || '.' || col FROM change_columns_before) AS known,
               target IN (SELECT tbl FROM change_columns UNION SELECT tbl || '.' || col FROM change_columns) AS there
          FROM change_announced) a
 WHERE NOT known OR kind = 'removes' AND there
 ORDER BY kind, target;

DO $$
DECLARE
  t text;
  c record;
  old_rows text;
  new_rows text;
  same text;       -- the columns that must be the same
  total bigint;
  lost bigint;     -- old rows that are not there any more
  added bigint;    -- rows that were not there before
  part bigint;
  differ text;
BEGIN
  FOR t IN SELECT DISTINCT tbl FROM change_columns_before ORDER BY tbl LOOP
    old_rows := format('pg_temp.%I', 'before_' || t);
    new_rows := format('public.%I', t);
    EXECUTE format('SELECT count(*) FROM %s', old_rows) INTO total;

    IF t NOT IN (SELECT tbl FROM change_columns) THEN
      INSERT INTO change_report (label, line) VALUES
        (CASE WHEN pg_temp.announced('removes', t) THEN 'On purpose' ELSE 'Stop' END,
         CASE WHEN pg_temp.announced('removes', t)
              THEN format('removes the table %s, which %s', t,
                          CASE total WHEN 0 THEN 'is empty' ELSE 'has rows' END)
              ELSE format('the table %s is gone, and the file does not announce it', t) END);
      CONTINUE;
    END IF;

    SELECT string_agg(pg_temp.compared(col, b.type, a.type), ', ' ORDER BY b.n) INTO same
      FROM change_columns_before b JOIN change_columns a USING (tbl, col)
     WHERE tbl = t AND NOT pg_temp.announced('changes', t || '.' || col);
    same := coalesce(same, '1');
    lost := pg_temp.missing(same, old_rows, new_rows);
    added := pg_temp.missing(same, new_rows, old_rows);

    IF lost > 0 AND NOT (added = 0 AND pg_temp.announced('removes rows', t)) THEN
      differ := NULL;
      IF lost = added THEN  -- no row is gone, so the columns can be named
        SELECT ', in: ' || string_agg(col, ', ' ORDER BY b.n) INTO differ
          FROM change_columns_before b JOIN change_columns a USING (tbl, col)
         WHERE tbl = t AND NOT pg_temp.announced('changes', t || '.' || col)
           AND pg_temp.missing(pg_temp.compared(col, b.type, a.type), old_rows, new_rows) > 0;
      END IF;
      INSERT INTO change_report (label, line)
      VALUES ('Stop', format('old rows of %s are %s', t,
                             CASE added WHEN 0 THEN 'gone' ELSE 'not the same any more' || coalesce(differ, '') END));
    ELSE
      IF added > 0 THEN
        INSERT INTO change_report (label, line) VALUES ('New', format('rows in %s', t));
      END IF;
      IF pg_temp.announced('removes rows', t) THEN
        INSERT INTO change_report (label, line)
        VALUES ('On purpose', format('removes %s of the rows of %s', pg_temp.percent(lost, total), t));
      END IF;
    END IF;

    FOR c IN
      SELECT b.col, t || '.' || b.col AS name, a.col IS NULL AS gone,
             -- Another type cannot always be turned back into the old one.
             format('%I::%s', b.col, CASE WHEN a.type = b.type THEN b.type ELSE 'pg_catalog.text' END) AS expr
        FROM change_columns_before b LEFT JOIN change_columns a USING (tbl, col)
       WHERE b.tbl = t ORDER BY b.n
    LOOP
      IF c.gone AND pg_temp.announced('removes', c.name) THEN
        EXECUTE format('SELECT count(*) FROM %s WHERE %I::text NOT IN ('''', ''{}'')', old_rows, c.col)
          INTO part;
        INSERT INTO change_report (label, line) VALUES
          ('On purpose', format('removes %s, which has a value in %s of the rows', c.name,
                                pg_temp.percent(part, total)));
      ELSIF c.gone THEN
        INSERT INTO change_report (label, line)
        VALUES ('Stop', format('the column %s is gone, and the file does not announce it', c.name));
      ELSIF pg_temp.announced('changes', c.name) THEN
        part := pg_temp.missing(same || ', ' || c.expr, old_rows, new_rows) - lost;
        INSERT INTO change_report (label, line) VALUES
          ('On purpose', format('changes %s in %s of the rows', c.name, pg_temp.percent(part, total)));
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- The next number of a counter must be free, or nobody can save a row any more.
DO $$
DECLARE
  c record;
  is_free boolean;
BEGIN
  FOR c IN SELECT tbl, col, pg_get_serial_sequence(format('public.%I', tbl), col) AS counter
             FROM change_columns ORDER BY 1, 2
  LOOP
    CONTINUE WHEN c.counter IS NULL;
    EXECUTE format('SELECT last_value + is_called::int > (SELECT coalesce(max(%I), 0) FROM public.%I) FROM %s',
                   c.col, c.tbl, c.counter) INTO is_free;
    IF NOT is_free THEN
      INSERT INTO change_report (label, line) VALUES
        ('Stop', format('the counter of %s.%s is behind its rows, so a new row could not be saved', c.tbl, c.col));
    END IF;
  END LOOP;
END $$;

INSERT INTO change_report (label, line)
SELECT 'Old rows', format('all kept, none changed%s, in %s tables',
         CASE WHEN EXISTS (SELECT FROM change_announced) THEN ', except what the file announces' ELSE '' END,
         (SELECT count(*) FROM change_structure_before WHERE kind = 'table'))
 WHERE NOT EXISTS (SELECT FROM change_report WHERE label = 'Stop');

-- One line for each part of the structure. A new or removed table gets one line,
-- not one for each of its columns.
INSERT INTO change_report (label, line)
SELECT CASE WHEN b.name IS NULL THEN 'New' WHEN a.name IS NULL THEN 'Goes away' ELSE 'Different now' END,
       kind || ' ' || name
       || CASE WHEN b.name IS NULL THEN rtrim(' ' || a.shown)
               WHEN a.shown <> b.shown
               THEN format(': %s -> %s', coalesce(nullif(b.shown, ''), 'plain'), coalesce(nullif(a.shown, ''), 'plain'))
               ELSE '' END
  FROM change_structure a FULL JOIN change_structure_before b USING (tbl, kind, name)
 WHERE (a.shown, a.detail) IS DISTINCT FROM (b.shown, b.detail)
   AND (kind = 'table' OR tbl = ''
        OR tbl IN (SELECT tbl FROM change_structure INTERSECT SELECT tbl FROM change_structure_before))
 ORDER BY kind, name;

INSERT INTO change_report (label, line)
SELECT * FROM (VALUES ('New', 'nothing'), ('Goes away', 'nothing'),
                      ('On purpose', 'the file announces nothing')) d (label, line)
 WHERE label NOT IN (SELECT r.label FROM change_report r);
