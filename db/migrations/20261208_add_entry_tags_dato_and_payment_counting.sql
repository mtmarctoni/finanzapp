-- Entry fields: free-form tags, a measured number with its unit (dato), and
-- payment counting for recurring records (cuenta_pagos, plan_total).
--
-- Additive only, no backfill: every new column is nullable or has a default
-- that describes existing rows correctly (no tags, no dato, not counted), so
-- no existing row of finance_entries or recurring_records is touched and no
-- stored cantidad changes.
-- Re-runnable: every statement is guarded.

ALTER TABLE finance_entries
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS dato_valor NUMERIC,
  ADD COLUMN IF NOT EXISTS dato_unidad VARCHAR(32);

ALTER TABLE recurring_records
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS cuenta_pagos BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS plan_total NUMERIC;

-- Tag filters ask "does this entry carry tag X", which GIN answers.
CREATE INDEX IF NOT EXISTS idx_finance_entries_tags
  ON finance_entries USING GIN (tags);

-- A dato is a value with its unit: both set or both empty.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'finance_entries_dato_pair_check'
      AND conrelid = 'finance_entries'::regclass
  ) THEN
    ALTER TABLE finance_entries
      ADD CONSTRAINT finance_entries_dato_pair_check
      CHECK ((dato_valor IS NULL) = (dato_unidad IS NULL));
  END IF;
END
$$;
