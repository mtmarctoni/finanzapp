-- How many bills of 500, 200, 100 and 50 euros a movement moves, and a new
-- kind of row, the count: the bills that were there at that moment. The cash
-- now is the last count, plus what went in after it, minus what went out.
--
-- Older rows keep their amount and their note, and have no bills. The version
-- of the app that is live while this runs still writes such rows.

ALTER TABLE safebox_movements
  ADD COLUMN IF NOT EXISTS bills_500 INTEGER,
  ADD COLUMN IF NOT EXISTS bills_200 INTEGER,
  ADD COLUMN IF NOT EXISTS bills_100 INTEGER,
  ADD COLUMN IF NOT EXISTS bills_50 INTEGER;

ALTER TABLE safebox_movements
  DROP CONSTRAINT IF EXISTS safebox_movements_type_check,
  DROP CONSTRAINT IF EXISTS safebox_movements_amount_check,
  DROP CONSTRAINT IF EXISTS safebox_movements_bills_check;

ALTER TABLE safebox_movements
  ADD CONSTRAINT safebox_movements_type_check
    CHECK (movement_type IN
      ('opening', 'deposit', 'withdrawal', 'adjustment', 'count')),
  -- A count of an empty box is 0.
  ADD CONSTRAINT safebox_movements_amount_check
    CHECK (
      CASE movement_type
        WHEN 'adjustment' THEN amount <> 0
        WHEN 'count' THEN amount >= 0
        ELSE amount > 0
      END
    ),
  -- All four or none, and then the amount is their sum.
  ADD CONSTRAINT safebox_movements_bills_check
    CHECK (
      CASE num_nonnulls(bills_500, bills_200, bills_100, bills_50)
        WHEN 0 THEN movement_type <> 'count'
        WHEN 4 THEN
          LEAST(bills_500, bills_200, bills_100, bills_50) >= 0
          AND amount = 500 * bills_500 + 200 * bills_200
            + 100 * bills_100 + 50 * bills_50
        ELSE FALSE
      END
    );
