-- Who created, changed, confirmed or deleted an entry, one line per write.
--
-- The table only grows: the app has no code that changes or deletes a line.
-- No foreign keys, because a line outlives its entry and its API key.
-- `before` and `after` hold the whole entry. `refused` is a try of an agent
-- that was not saved, so it has no entry.
--
-- Apply it before the code that needs it goes live: that code stores an entry
-- and its line in one statement, so it cannot save an entry without this table.
-- Re-runnable: every statement is guarded.

CREATE TABLE IF NOT EXISTS entry_changes (
  id BIGINT GENERATED ALWAYS AS IDENTITY,
  user_id VARCHAR(255) NOT NULL,
  entry_id VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  action VARCHAR(16) NOT NULL,
  via VARCHAR(32) NOT NULL,
  actor_name VARCHAR(255),
  api_key_id UUID,
  before JSONB,
  after JSONB,
  sent TEXT,
  reason TEXT,
  CONSTRAINT entry_changes_pkey PRIMARY KEY (id),
  CONSTRAINT entry_changes_action_check
    CHECK (action IN ('created', 'changed', 'confirmed', 'deleted', 'refused')),
  CONSTRAINT entry_changes_entry_check
    CHECK ((action = 'refused') = (entry_id IS NULL))
);

-- The history of one entry, oldest line first.
CREATE INDEX IF NOT EXISTS idx_entry_changes_entry
  ON entry_changes (user_id, entry_id, id);

-- The newest lines of a user.
CREATE INDEX IF NOT EXISTS idx_entry_changes_newest
  ON entry_changes (user_id, created_at DESC);

-- The lines of one key, for the daily limit of refused tries.
CREATE INDEX IF NOT EXISTS idx_entry_changes_key
  ON entry_changes (api_key_id, action, created_at);
