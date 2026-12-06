-- Migration: initial schema
--
-- The tables that existed before migrations were tracked in this folder, in
-- the shape the later migrations expect to find them. On an empty database the
-- runner applies this file first and every dated migration after it, which
-- rebuilds the full current schema from one path.
--
-- An existing database (production) already has these tables. There, this
-- file is recorded by `pnpm db:baseline` and never executed; every statement
-- is guarded with IF NOT EXISTS all the same.
--
-- Columns and tables added by later migrations are deliberately absent:
--   quien                                    20250420_add_quien_field
--   api_keys                                 20250426_create_api_keys
--   merchant_id, content_hash, origen,
--   confianza                                20260926_add_receipt_ingestion
--
-- The ad-hoc scripts that originally built recurring_records and users are
-- kept for reference in db/archive/. They add CHECK constraints, a UNIQUE
-- email, a foreign key and indexes that this file (like the former
-- db/schema.sql) does not; see docs/local-database.md.

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(255) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS finance_entries (
  id VARCHAR(255) PRIMARY KEY,
  fecha TIMESTAMP WITH TIME ZONE NOT NULL,
  tipo VARCHAR(255) NOT NULL,
  accion VARCHAR(255) NOT NULL,
  que VARCHAR(255) NOT NULL,
  plataforma_pago VARCHAR(255) NOT NULL,
  cantidad NUMERIC NOT NULL,
  detalle1 VARCHAR(255),
  detalle2 VARCHAR(255),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  user_id VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS recurring_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  amount NUMERIC NOT NULL,
  frequency VARCHAR(20) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  last_generated DATE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  plataforma_pago VARCHAR(50) NOT NULL DEFAULT 'any',
  accion VARCHAR(20) NOT NULL DEFAULT 'Gasto',
  tipo VARCHAR(100) NOT NULL DEFAULT '',
  detalle1 VARCHAR(255) NOT NULL DEFAULT '',
  detalle2 VARCHAR(255) NOT NULL DEFAULT '',
  dia SMALLINT NOT NULL DEFAULT 1,
  user_id VARCHAR(255)
);
