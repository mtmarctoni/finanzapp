-- One new file and the check around it, in one transaction: either all of it is
-- kept, or nothing. run.sh sets CHANGE_FILE and the variables. It
-- prints names and percentages, never a value.
SET client_min_messages = error;
\set text `cat "$CHANGE_FILE"`

BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL change.text = :'text';
SET LOCAL change.busy = :'busy';
-- The app waits for this transaction. So it ends when the file takes too long, and
-- also when the computer that runs it is gone.
SET LOCAL statement_timeout = :'limit';
SET LOCAL idle_in_transaction_session_timeout = '10s';
SET LOCAL timezone = 'UTC';
SET LOCAL search_path = pg_catalog, pg_temp;
\ir structure.sql
\ir before.sql

-- The text runs as one block. So it cannot end the transaction, give a command
-- to psql or print a row.
SET LOCAL search_path TO DEFAULT;
DO $$ BEGIN EXECUTE current_setting('change.text'); END $$;
-- What a file puts off until the end happens here, before the check.
SET CONSTRAINTS ALL IMMEDIATE;

SET LOCAL timezone = 'UTC';
SET LOCAL search_path = pg_catalog, pg_temp;
\ir after.sql

SELECT rpad(CASE WHEN n = min(n) OVER (PARTITION BY label) THEN '  ' || label ELSE '' END, 17) || line
  FROM change_report
 WHERE :'report' = 'on' OR label = 'Stop'
 ORDER BY array_position(ARRAY['Stop', 'Old rows', 'New', 'Different now', 'Goes away', 'On purpose'], label), n;
DO $$
BEGIN
  IF EXISTS (SELECT FROM change_report WHERE label = 'Stop') THEN
    RAISE EXCEPTION USING ERRCODE = 'STOP1';
  END IF;
END $$;

INSERT INTO public.schema_migrations (name, checksum) VALUES (:'name', :'sum');
COMMIT;
