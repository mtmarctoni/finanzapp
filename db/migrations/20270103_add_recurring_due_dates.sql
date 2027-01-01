-- A payment of Recurrentes now says when it comes: every N weeks or months, counted
-- from one or two first dates. Until now it had only a word and a day of the month.
-- A new table says which due dates are done, and with which entry.
ALTER TABLE recurring_records
  ADD COLUMN every_n SMALLINT,
  ADD COLUMN unit VARCHAR(5),
  ADD COLUMN first_dates DATE[] NOT NULL DEFAULT '{}',
  ADD COLUMN starts_on DATE,
  ADD COLUMN ends_on DATE,
  ADD COLUMN refused_entries TEXT[] NOT NULL DEFAULT '{}';

-- The payments of now. A monthly one gets its day in January 2027. A yearly or a weekly
-- one gets no date: nobody stored its month or its weekday, so the page asks for it.
UPDATE recurring_records
   SET every_n = CASE frequency WHEN 'biweekly' THEN 2 WHEN 'yearly' THEN 12 ELSE 1 END,
       unit = CASE WHEN frequency IN ('weekly', 'biweekly') THEN 'week' ELSE 'month' END,
       first_dates = CASE frequency WHEN 'monthly' THEN ARRAY[make_date(2027, 1, dia)] ELSE '{}' END;

ALTER TABLE recurring_records
  ALTER COLUMN every_n SET NOT NULL,
  ALTER COLUMN unit SET NOT NULL,
  ADD CONSTRAINT recurring_records_rhythm_check CHECK (
    every_n BETWEEN 1 AND 60 AND unit IN ('week', 'month')
    AND cardinality(first_dates) <= 2 AND array_position(first_dates, NULL) IS NULL);

-- The version that is live knows only the word and the day. It may save them for some
-- minutes more, or again after a step back. This keeps both ways the same, until the
-- columns `frequency` and `dia` go away.
CREATE FUNCTION same_rhythm() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.every_n IS NULL
     OR (TG_OP = 'UPDATE' AND (NEW.frequency, NEW.dia) IS DISTINCT FROM (OLD.frequency, OLD.dia)) THEN
    -- Saved by the old version.
    NEW.every_n := CASE NEW.frequency WHEN 'biweekly' THEN 2 WHEN 'yearly' THEN 12 ELSE 1 END;
    NEW.unit := CASE WHEN NEW.frequency IN ('weekly', 'biweekly') THEN 'week' ELSE 'month' END;
    NEW.first_dates := CASE NEW.frequency WHEN 'monthly' THEN ARRAY[make_date(2027, 1, NEW.dia)] ELSE '{}' END;
    -- A month with a line stays done, also when the new day comes later in it.
    NEW.starts_on := greatest(NEW.starts_on, (
      SELECT (date_trunc('month', max(due_date)) + INTERVAL '1 month')::date
        FROM recurring_due_dates WHERE record_id = NEW.id));
  ELSE
    -- Saved by the new version: the nearest word that the old one knows.
    NEW.frequency := CASE
      WHEN NEW.unit = 'week' AND NEW.every_n = 1 THEN 'weekly'
      WHEN NEW.unit = 'week' OR cardinality(NEW.first_dates) = 2 THEN 'biweekly'
      WHEN NEW.every_n < 4 THEN 'monthly'
      ELSE 'yearly' END;
    NEW.dia := coalesce(extract(day FROM NEW.first_dates[1]), NEW.dia);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER same_rhythm BEFORE INSERT OR UPDATE ON recurring_records
  FOR EACH ROW EXECUTE FUNCTION same_rhythm();

-- One line for each due date that is done: with its entry, or without one for
-- "este mes no". `found` is true when the entry was there before "Guardar".
CREATE TABLE recurring_due_dates (
  record_id UUID NOT NULL REFERENCES recurring_records (id) ON DELETE CASCADE,
  due_date DATE NOT NULL,
  entry_id VARCHAR(255) UNIQUE REFERENCES finance_entries (id) ON DELETE CASCADE,
  found BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (record_id, due_date)
);
