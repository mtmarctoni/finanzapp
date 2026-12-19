import {
  deleteEntriesByIds,
  exportEntries,
  findEntries,
  insertEntry,
  listUserTags,
  updateEntryById,
} from '@/lib/entries/repo';

const mockWithPool = jest.fn();
const mockWithClient = jest.fn();
jest.mock('@/lib/db', () => ({
  withPool: (callback: unknown) => mockWithPool(callback),
  withClient: (callback: unknown) => mockWithClient(callback),
}));

describe('deleteEntriesByIds', () => {
  let query: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    query = jest.fn().mockResolvedValue({ rows: [] });
    mockWithClient.mockImplementation(
      async (callback: (client: { query: typeof query }) => unknown) =>
        callback({ query }),
    );
  });

  it('binds varchar entry IDs as text and restricts deletion to the current user', async () => {
    const ids = ['entry-1', 'entry-2'];
    await deleteEntriesByIds(ids, 'user-1');

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('DELETE FROM finance_entries');
    expect(sql).toContain('user_id = $1');
    expect(sql).toContain('id = ANY($2::text[])');
    expect(params).toEqual(['user-1', ids]);
  });

  it('skips the database when no IDs are selected', async () => {
    await deleteEntriesByIds([], 'user-1');

    expect(mockWithClient).not.toHaveBeenCalled();
  });
});

describe('findEntries / compileFilter', () => {
  let query: jest.Mock;
  let countSql: string;
  let countParams: (string | number)[];
  let tableSql: string;
  let tableParams: (string | number)[];

  beforeEach(() => {
    jest.clearAllMocks();
    query = jest.fn().mockResolvedValue({ rows: [{ count: 0 }] });
    mockWithPool.mockImplementation(
      async (callback: (client: { query: typeof query }) => unknown) => {
        return callback({ query });
      },
    );
  });

  function capture() {
    countSql = query.mock.calls[0][0] as string;
    countParams = query.mock.calls[0][1] as (string | number)[];
    tableSql = query.mock.calls[1][0] as string;
    tableParams = query.mock.calls[1][1] as (string | number)[];
  }

  it('builds que, min and max amount clauses in parameter order', async () => {
    await findEntries(
      {
        page: 1,
        itemsPerPage: 10,
        search: 'agua',
        accion: 'Gasto',
        tipo: 'Vivienda',
        que: 'Alquiler',
        minAmount: 50,
        maxAmount: 500,
      },
      'user-1',
    );
    capture();

    expect(countSql).toContain('accion ILIKE $1');
    expect(countSql).toContain('accion = $2');
    expect(countSql).toContain('tipo = $3');
    expect(countSql).toContain('que = $4');
    expect(countSql).toContain('cantidad >= $5');
    expect(countSql).toContain('cantidad <= $6');
    expect(countSql).toContain('user_id = $7');
    expect(countParams).toEqual([
      '%agua%',
      'Gasto',
      'Vivienda',
      'Alquiler',
      50,
      500,
      'user-1',
    ]);
  });

  it('ignores the que filter when it equals todos', async () => {
    await findEntries(
      {
        page: 1,
        itemsPerPage: 10,
        tipo: 'Vivienda',
        que: 'todos',
      },
      'user-1',
    );
    capture();

    expect(countSql).not.toContain('que =');
    expect(countSql).toContain('tipo = $1');
    expect(countSql).toContain('user_id = $2');
    expect(countParams).toEqual(['Vivienda', 'user-1']);
  });

  it('omits min/max clauses when the amounts are undefined', async () => {
    await findEntries(
      { page: 1, itemsPerPage: 10, tipo: 'Vivienda' },
      'user-1',
    );
    capture();

    expect(countSql).not.toContain('cantidad >=');
    expect(countSql).not.toContain('cantidad <=');
  });

  it('parameterizes special characters instead of concatenating them', async () => {
    await findEntries(
      {
        page: 1,
        itemsPerPage: 10,
        tipo: 'Vivienda & 50%',
        search: '100% Hipoteca',
      },
      'user-1',
    );
    capture();

    // Raw values must never appear inside the SQL string.
    expect(countSql).not.toContain('Vivienda & 50%');
    expect(countSql).not.toContain('100% Hipoteca');
    // The tipo is bound verbatim; the search term is escaped for LIKE.
    expect(countParams[1]).toBe('Vivienda & 50%');
    expect(countParams[0]).toBe('%100\\% Hipoteca%');
  });

  it('sorts via the whitelisted column and paginates with bound params', async () => {
    await findEntries(
      {
        page: 3,
        itemsPerPage: 10,
        tipo: 'Vivienda',
        sortBy: 'cantidad',
        sortOrder: 'asc',
      },
      'user-1',
    );
    capture();

    expect(tableSql).toContain('ORDER BY cantidad ASC');
    expect(tableSql).toContain('LIMIT $3');
    expect(tableSql).toContain('OFFSET $4');
    expect(tableParams).toEqual(['Vivienda', 'user-1', 10, 20]);
  });

  it('falls back to fecha DESC for unknown sort fields', async () => {
    await findEntries(
      { page: 1, itemsPerPage: 10, sortBy: 'id', sortOrder: 'desc' },
      'user-1',
    );
    capture();

    expect(tableSql).toContain('ORDER BY fecha DESC');
  });

  it('filters by a tag bound as a parameter, never spliced into the SQL', async () => {
    await findEntries(
      { page: 1, itemsPerPage: 10, tipo: 'Viaje', tag: "GSX'; DROP" },
      'user-1',
    );
    capture();

    expect(countSql).toContain('tags @> ARRAY[$2]::text[]');
    expect(countSql).not.toContain('GSX');
    expect(countParams).toEqual(['Viaje', "GSX'; DROP", 'user-1']);
    expect(tableSql).toContain('tags @> ARRAY[$2]::text[]');
  });

  it('selects the tags and the dato of each entry', async () => {
    await findEntries({ page: 1, itemsPerPage: 10 }, 'user-1');
    capture();

    expect(tableSql).toMatch(/\btags\b/);
    expect(tableSql).toContain('dato_valor');
    expect(tableSql).toContain('dato_unidad');
  });

  it('skips counting payments when the page is empty', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ count: 0 }] })
      .mockResolvedValueOnce({ rows: [] });

    await findEntries({ page: 1, itemsPerPage: 10 }, 'user-1');

    expect(query).toHaveBeenCalledTimes(2);
  });

  it('still returns the entries when counting payments fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    query
      .mockResolvedValueOnce({ rows: [{ count: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 'entry-1', que: 'Hipoteca' }] })
      .mockRejectedValueOnce(new Error('boom'));

    const result = await findEntries({ page: 1, itemsPerPage: 10 }, 'user-1');

    expect(query).toHaveBeenCalledTimes(3);
    expect(result.entries).toEqual([
      { id: 'entry-1', que: 'Hipoteca', pago: null },
    ]);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

const BASE_INPUT = {
  fecha: '2026-12-08T10:00:00.000Z',
  tipo: 'Transporte',
  accion: 'Gasto',
  que: 'Gasolina',
  plataforma_pago: 'Revolut',
  cantidad: 40,
};

describe('insertEntry', () => {
  let query: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    query = jest.fn().mockResolvedValue({ rows: [] });
  });

  it('runs a single INSERT, with empty tags and no dato, when the input has no tags', async () => {
    await insertEntry(BASE_INPUT, 'user-1', { query });

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO finance_entries');
    expect(sql).toContain('tags');
    expect(params).toContainEqual([]);
    expect(params.slice(-2)).toEqual([null, null]);
    expect(mockWithClient).not.toHaveBeenCalled();
    expect(mockWithPool).not.toHaveBeenCalled();
  });

  it('looks up the existing tags through the caller executor and stores their spelling', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ tag: 'Viaje Amsterdam' }] })
      .mockResolvedValueOnce({ rows: [] });

    await insertEntry(
      {
        ...BASE_INPUT,
        tags: ['viaje amsterdam', ' GSX '],
        dato_valor: 172,
        dato_unidad: 'km',
      },
      'user-1',
      { query },
    );

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][1]).toEqual(['user-1']);
    const params = query.mock.calls[1][1] as unknown[];
    expect(params).toContainEqual(['Viaje Amsterdam', 'GSX']);
    expect(params.slice(-2)).toEqual([172, 'km']);
    expect(mockWithPool).not.toHaveBeenCalled();
  });
});

describe('listUserTags', () => {
  it('reads tags of entries and recurring records, most used first', async () => {
    const query = jest
      .fn()
      .mockResolvedValue({ rows: [{ tag: 'GSX' }, { tag: 'Viaje' }] });

    await expect(listUserTags('user-1', { query })).resolves.toEqual([
      'GSX',
      'Viaje',
    ]);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('finance_entries');
    expect(sql).toContain('recurring_records');
    expect(sql).toMatch(/ORDER BY COUNT\(\*\) DESC/);
    expect(params).toEqual(['user-1']);
  });
});

describe('updateEntryById', () => {
  let query: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    query = jest.fn().mockResolvedValue({ rows: [] });
    mockWithClient.mockImplementation(
      async (callback: (client: { query: typeof query }) => unknown) =>
        callback({ query }),
    );
  });

  it('leaves tags and dato out of the UPDATE when the input omits them', async () => {
    await updateEntryById('entry-1', BASE_INPUT, 'user-1');

    expect(query).toHaveBeenCalledTimes(1);
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain('UPDATE finance_entries');
    expect(sql).not.toMatch(/\btags\b/);
    expect(sql).not.toContain('dato_valor');
  });

  it('clears tags and dato when given an empty list and nulls', async () => {
    await updateEntryById(
      'entry-1',
      { ...BASE_INPUT, tags: [], dato_valor: null, dato_unidad: null },
      'user-1',
    );

    const [sql, params] = query.mock.lastCall as [string, unknown[]];
    expect(sql).toMatch(/\btags\b/);
    expect(sql).toContain('dato_valor');
    expect(sql).toContain('dato_unidad');
    expect(params).toContainEqual([]);
  });
});

describe('exportEntries', () => {
  let query: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    query = jest.fn().mockResolvedValue({ rows: [] });
    mockWithClient.mockImplementation(
      async (callback: (client: { query: typeof query }) => unknown) =>
        callback({ query }),
    );
  });

  it('exports only the entries carrying the tag, bound as a parameter', async () => {
    await exportEntries({ tag: 'Prueba & co' }, 'user-1');

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('tags @> ARRAY[$1]::text[]');
    expect(sql).not.toContain('Prueba');
    expect(params).toEqual(['Prueba & co', 'user-1']);
  });

  it('exports only the entries of the chosen type (accion)', async () => {
    await exportEntries({ accion: 'Gasto' }, 'user-1');

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('accion = $1');
    expect(sql).not.toContain('tipo =');
    expect(params).toEqual(['Gasto', 'user-1']);
  });
});
