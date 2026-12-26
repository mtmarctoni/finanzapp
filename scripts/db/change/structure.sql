-- What the database consists of, without its rows and without the list of the
-- files that ran. The order of the columns does not count. "shown" goes on the page;
-- "detail" does not, because a rule or a default can hold a value of a row.
CREATE TEMP VIEW change_structure AS
WITH tables AS (
  SELECT oid, relname::text AS tbl,
         concat_ws(', ', CASE relpersistence WHEN 'u' THEN 'unlogged' END,
                   CASE WHEN relrowsecurity THEN 'row security' END) AS form
    FROM pg_class
   WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
     AND relname <> 'schema_migrations'
), of_extensions AS (
  SELECT objid FROM pg_depend WHERE deptype = 'e'
), things (tbl, kind, name, shown, detail) AS (
  SELECT tbl, 'table', tbl, form, '' FROM tables
  UNION ALL
  SELECT tbl, 'column', attname,
         format_type(atttypid, atttypmod) || CASE WHEN attnotnull THEN ' not null' ELSE '' END,
         concat_ws(' ', nullif(attcollation, 0)::regcollation, nullif(attidentity, ''),
                   nullif(attgenerated, ''), pg_get_expr(adbin, adrelid))
    FROM tables
    JOIN pg_attribute ON attrelid = tables.oid AND attnum > 0 AND NOT attisdropped
    LEFT JOIN pg_attrdef ON adrelid = attrelid AND adnum = attnum
  UNION ALL
  SELECT tbl, 'rule', conname, '', pg_get_constraintdef(c.oid)
    FROM tables JOIN pg_constraint c ON conrelid = tables.oid
  UNION ALL
  -- An index that belongs to a rule is in the line of that rule.
  SELECT tbl, 'index', relname, '',
         CASE WHEN indisunique THEN 'unique ' ELSE '' END
         || regexp_replace(pg_get_indexdef(indexrelid), '^.* USING ', '')
    FROM tables JOIN pg_index ON indrelid = tables.oid JOIN pg_class i ON i.oid = indexrelid
   WHERE NOT EXISTS (SELECT FROM pg_constraint
                      WHERE conindid = indexrelid AND contype IN ('p', 'u', 'x'))
  UNION ALL
  SELECT tbl, 'trigger', tgname, '', pg_get_triggerdef(g.oid)
    FROM tables JOIN pg_trigger g ON tgrelid = tables.oid AND NOT tgisinternal
  UNION ALL
  SELECT tbl, 'rewrite', rulename, '', pg_get_ruledef(r.oid)
    FROM tables JOIN pg_rewrite r ON ev_class = tables.oid
  UNION ALL
  -- A counter that belongs to a column is in the line of that column.
  SELECT '', 'sequence', relname, '', ''
    FROM pg_class s
   WHERE relnamespace = 'public'::regnamespace AND relkind = 'S'
     AND NOT EXISTS (SELECT FROM pg_depend WHERE objid = s.oid AND deptype IN ('a', 'i'))
  UNION ALL
  SELECT '', 'function', format('%s(%s)', proname, pg_get_function_identity_arguments(oid)), '',
         format('returns %s, text %s', format_type(prorettype, NULL), left(md5(prosrc), 8))
    FROM pg_proc
   WHERE pronamespace = 'public'::regnamespace AND oid NOT IN (TABLE of_extensions)
  UNION ALL
  SELECT '', 'view', relname, '', format('text %s', left(md5(pg_get_viewdef(oid)), 8))
    FROM pg_class
   WHERE relnamespace = 'public'::regnamespace AND relkind IN ('v', 'm')
     AND oid NOT IN (TABLE of_extensions)
  UNION ALL
  SELECT '', 'type', typname, '',
         coalesce((SELECT string_agg(enumlabel, ', ' ORDER BY enumsortorder)
                     FROM pg_enum WHERE enumtypid = t.oid),
                  format_type(typbasetype, typtypmod))
    FROM pg_type t
   WHERE typnamespace = 'public'::regnamespace AND typtype IN ('e', 'd')
     AND oid NOT IN (TABLE of_extensions)
  UNION ALL
  SELECT '', 'extension', extname, '', '' FROM pg_extension WHERE extname <> 'plpgsql'
)
SELECT tbl, kind,
       CASE WHEN tbl = '' OR kind = 'table' THEN name ELSE tbl || '.' || name END AS name,
       shown, replace(detail, 'public.', '') AS detail
  FROM things;

-- The columns of every table, each with the type in which it is compared. Types
-- that cannot be compared, or that a file can remove, are compared as text.
CREATE TEMP VIEW change_columns AS
SELECT relname::text AS tbl, attname::text AS col, attnum AS n,
       format('pg_catalog.%I',
              CASE WHEN typnamespace <> 'pg_catalog'::regnamespace
                     OR typname IN ('json', '_json', 'xml', '_xml')
                   THEN 'text' ELSE typname END) AS type
  FROM pg_class
  JOIN pg_attribute ON attrelid = pg_class.oid AND attnum > 0 AND NOT attisdropped
  JOIN pg_type ON pg_type.oid = atttypid
 WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p');
