-- Production was first built by hand, so it differs a little from these files.
-- After this file every database has the same structure.
--
-- Production gets two amounts without a limit of two decimals, as the app expects
-- them: half of 12.51 is 6.255, and it was stored as 6.26. No old value changes.
--
-- The other databases get what production has had since 2025: the type of one
-- column, seven rules and eight indexes. In production those lines change nothing.
ALTER TABLE finance_entries ALTER COLUMN cantidad TYPE NUMERIC;
ALTER TABLE recurring_records ALTER COLUMN amount TYPE NUMERIC;
ALTER TABLE recurring_records ALTER COLUMN user_id TYPE TEXT;

-- From now on an entry can only belong to a user in the table `users`. The test
-- sign-in stored its user with another id than its entries have, so that user gets
-- a second row here. Production has no such entry.
INSERT INTO users (id, name, email)
SELECT user_id, 'Test', user_id || '@example.com'
  FROM (SELECT user_id FROM finance_entries UNION SELECT user_id FROM recurring_records) AS owners
 WHERE user_id IS NOT NULL
   AND NOT EXISTS (SELECT FROM users WHERE id = owners.user_id);

DO $$
DECLARE
  rule record;
BEGIN
  FOR rule IN
    SELECT * FROM (VALUES
      ('users', 'users_email_key', 'UNIQUE (email)'),
      ('finance_entries', 'finance_entries_user_id_fkey', 'FOREIGN KEY (user_id) REFERENCES users (id)'),
      ('recurring_records', 'recurring_records_user_fkey', 'FOREIGN KEY (user_id) REFERENCES users (id)'),
      ('recurring_records', 'recurring_records_accion_check', 'CHECK (accion IN (''Ingreso'', ''Gasto'', ''Inversión''))'),
      -- The same rule once more. Production has both.
      ('recurring_records', 'valid_accion', 'CHECK (accion IN (''Ingreso'', ''Gasto'', ''Inversión''))'),
      ('recurring_records', 'recurring_records_dia_check', 'CHECK (dia >= 1 AND dia <= 31)'),
      ('recurring_records', 'recurring_records_frequency_check', 'CHECK (frequency IN (''monthly'', ''weekly'', ''biweekly'', ''yearly''))')
    ) AS r (tbl, name, def)
  LOOP
    IF NOT EXISTS (
      SELECT FROM pg_constraint
       WHERE conname = rule.name AND conrelid = format('public.%I', rule.tbl)::regclass
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I %s', rule.tbl, rule.name, rule.def);
    END IF;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_recurring_records_accion ON recurring_records (accion);
CREATE INDEX IF NOT EXISTS idx_recurring_records_active ON recurring_records (active);
CREATE INDEX IF NOT EXISTS idx_recurring_records_detalle1 ON recurring_records (detalle1);
CREATE INDEX IF NOT EXISTS idx_recurring_records_detalle2 ON recurring_records (detalle2);
CREATE INDEX IF NOT EXISTS idx_recurring_records_dia ON recurring_records (dia);
CREATE INDEX IF NOT EXISTS idx_recurring_records_last_generated ON recurring_records (last_generated);
CREATE INDEX IF NOT EXISTS idx_recurring_records_plataforma_pago ON recurring_records (plataforma_pago);
CREATE INDEX IF NOT EXISTS idx_recurring_records_tipo ON recurring_records (tipo);
