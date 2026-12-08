/**
 * Read the parts of the catalog that scripts/db/expected-schema.ts describes.
 */
interface Queryable {
  /** Every catalog query here selects one text column named `name`. */
  query(sql: string): Promise<{ rows: { name: string }[] }>;
}

export interface CatalogSnapshot {
  tables: Set<string>;
  /** `table.column` */
  columns: Set<string>;
  indexes: Set<string>;
  /** `table.constraint` */
  constraints: Set<string>;
}

export async function readCatalog(client: Queryable): Promise<CatalogSnapshot> {
  const tables = await client.query(
    `SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );
  const columns = await client.query(
    `SELECT table_name || '.' || column_name AS name
       FROM information_schema.columns WHERE table_schema = 'public'`,
  );
  const indexes = await client.query(
    `SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public'`,
  );
  const constraints = await client.query(
    `SELECT c.relname || '.' || con.conname AS name
       FROM pg_constraint con
       JOIN pg_class c ON c.oid = con.conrelid
      WHERE con.connamespace = 'public'::regnamespace`,
  );
  const names = (rows: { name: string }[]) => new Set(rows.map((r) => r.name));
  return {
    tables: names(tables.rows),
    columns: names(columns.rows),
    indexes: names(indexes.rows),
    constraints: names(constraints.rows),
  };
}
