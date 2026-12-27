# Archived schema scripts

These scripts built `recurring_records` and `users` before migrations were
tracked in `db/migrations/`. They are kept for reference only: the migration
runner never reads this folder, and their end result is part of
`db/migrations/00000000_initial_schema.sql`.

Some of them add constraints and indexes that the initial schema does not.
Production has had them since then. `20270102_match_production_rules.sql` gives
them to every other database.
