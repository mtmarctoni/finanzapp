import { historyText } from '@/components/records/history-text';
import type {
  ChangeVia,
  EntryChange,
  EntryHistory,
  EntrySnapshot,
} from '@/types/entry-history';

const OPTIONS = {
  timeZone: 'Europe/Madrid',
  now: new Date('2026-12-26T19:30:00Z'),
};

const SAVED_AT = '2026-12-26T12:05:00.000Z';
const CHANGED_AT = '2026-12-26T19:14:00.000Z';

const REPSOL: EntrySnapshot = {
  fecha: '2026-12-26T12:05:00+00:00',
  tipo: 'Coche',
  accion: 'Gasto',
  que: 'Gasolina',
  plataforma_pago: 'Revolut',
  cantidad: 15,
  detalle1: null,
  detalle2: 'Repsol',
  quien: 'Yo',
  tags: [],
  dato_valor: null,
  dato_unidad: null,
  origen: 'agente',
};

const WAITING = 'agente_revisar:n';

const PHRASE = '15 euros de gasolina en Repsol';
const SENT = JSON.stringify({
  importe: 15,
  comercio: 'Repsol',
  categoria: 'Coche > Gasolina',
  frase: PHRASE,
});

function created(
  via: ChangeVia,
  rest: Partial<EntryChange> = {},
  stored: Partial<EntrySnapshot> = {},
): EntryChange {
  return {
    id: '1',
    created_at: SAVED_AT,
    action: 'created',
    via,
    actor_name: null,
    before: null,
    after: { ...REPSOL, ...stored },
    sent: null,
    ...rest,
  };
}

const byAtlas = (sent: string, stored: Partial<EntrySnapshot> = {}) =>
  created('agent', { actor_name: 'Atlas', sent }, stored);

function changed(
  before: Partial<EntrySnapshot>,
  after: Partial<EntrySnapshot>,
  rest: Partial<EntryChange> = {},
): EntryChange {
  return {
    id: '2',
    created_at: CHANGED_AT,
    action: 'changed',
    via: 'app',
    actor_name: null,
    before: { ...REPSOL, ...before },
    after: { ...REPSOL, ...before, ...after },
    sent: null,
    ...rest,
  };
}

/** The texts, with a plain space before the euro sign. */
function read(
  lines: EntryChange[],
  created_at: EntryHistory['created_at'] = SAVED_AT,
) {
  const text = historyText({ created_at, lines }, OPTIONS);
  return {
    summary: text.summary,
    items: text.items.map(({ title, when, details }) => ({
      title,
      when,
      details: details.map((detail) => detail.replaceAll('\u00a0', ' ')),
    })),
  };
}

/** The details of one change, after an entry that the owner created. */
function readChange(
  before: Partial<EntrySnapshot>,
  after: Partial<EntrySnapshot>,
) {
  const { summary, items } = read([created('app'), changed(before, after)]);
  expect(summary).toBe('Tú · 1 cambio');
  expect(items).toHaveLength(2);
  expect(items[1]).toMatchObject({
    title: 'Tú lo cambiaste',
    when: '26 dic, 20:14',
  });
  return items[1].details;
}

describe('who created it', () => {
  it.each<[ChangeVia, string | null, string, string]>([
    ['app', null, 'Tú lo creaste', 'Tú'],
    ['duplicate', null, 'Tú lo duplicaste de otro registro', 'Tú'],
    ['recurring', null, 'Tú lo creaste desde Recurrentes', 'Tú'],
    ['chat', null, 'El Asistente lo creó', 'El Asistente'],
    ['capture', 'iPhone', 'Llegó como captura (iPhone)', 'iPhone'],
    ['api', 'Importador', 'Importador lo creó', 'Importador'],
    ['agent', 'Atlas', 'Atlas lo guardó', 'Atlas'],
  ])('%s', (via, actor_name, title, summary) => {
    expect(read([created(via, { actor_name })])).toEqual({
      summary,
      items: [{ title, when: '26 dic, 13:05', details: [] }],
    });
  });

  it('gives the year of a line from another year', () => {
    const { items } = read([
      created('app', { created_at: '2025-12-26T12:05:00.000Z' }),
    ]);
    expect(items[0].when).toBe('26 dic 2025, 13:05');
  });
});

describe('what an agent sent', () => {
  it('has the phrase, what was sent and what FinanzApp chose', () => {
    expect(read([byAtlas(SENT)])).toEqual({
      summary: 'Atlas',
      items: [
        {
          title: 'Atlas lo guardó',
          when: '26 dic, 13:05',
          details: [
            `«${PHRASE}»`,
            'Envió: 15,00 € · Repsol · Coche > Gasolina',
            'FinanzApp puso: Revolut',
          ],
        },
      ],
    });
  });

  it('names the half of the owner on the shared account', () => {
    const { items } = read([
      byAtlas('{"importe":15,"comercio":"repsol"}', {
        plataforma_pago: 'Joyntlanda',
        cantidad: 7.5,
      }),
    ]);
    expect(items[0].details).toEqual([
      'Envió: 15,00 € · repsol',
      'FinanzApp puso: Repsol · Coche > Gasolina · Joyntlanda · tu mitad, 7,50 €',
    ]);
  });

  it('names no half while the amount is not known', () => {
    const { items } = read([
      byAtlas('{"comercio":"Repsol"}', {
        plataforma_pago: 'Joyntlanda',
        cantidad: 0,
      }),
    ]);
    expect(items[0].details).toEqual([
      'Envió: Repsol',
      'FinanzApp puso: Coche > Gasolina · Joyntlanda',
    ]);
  });

  it('lists every field that was sent, in order', () => {
    const { items } = read([
      byAtlas(
        JSON.stringify({
          dudoso: true,
          quien: 'Marta',
          dato: { valor: 45.2, unidad: 'L' },
          etiquetas: ['viaje'],
          nota: '1.200 JPY',
          accion: 'Ingreso',
          hora: '21:10',
          dia: '2026-12-25',
          categoria: 'Comida > Restaurantes',
        }),
        { tipo: 'Comida', que: 'Restaurantes', detalle2: null },
      ),
    ]);
    expect(items[0].details).toEqual([
      'Envió: Comida > Restaurantes · 25 dic · 21:10 · Ingreso · Nota: 1.200 JPY · Etiquetas: viaje · Dato: 45,2 L · Quién: Marta · con dudas',
      'FinanzApp puso: Revolut',
    ]);
  });

  it('leaves out what FinanzApp did not choose', () => {
    const { items } = read([
      byAtlas(
        '{"comercio":"Repsol","categoria":"Coche > Gasolina","pago":"Revolut"}',
      ),
    ]);
    expect(items[0].details).toEqual([
      'Envió: Repsol · Coche > Gasolina · Revolut',
    ]);
  });

  it('cleans the texts and skips other fields', () => {
    const { items } = read([
      byAtlas(
        '{"id":"x","mi_parte":3,"importe":15,"comercio":"  Repsol ","pago":null}',
      ),
    ]);
    expect(items[0].details[0]).toBe('Envió: 15,00 € · Repsol');
  });

  it('counts a value of another type as not sent', () => {
    const { items } = read([
      byAtlas(
        JSON.stringify({
          importe: '15',
          comercio: ['Repsol'],
          dia: 'ayer',
          etiquetas: ['', 3, 'viaje'],
          dato: { valor: '45', unidad: 'L' },
          dudoso: 'true',
          frase: '  ',
        }),
      ),
    ]);
    expect(items[0].details[0]).toBe('Envió: Etiquetas: viaje');
  });

  it('says that the text was too long when it was cut', () => {
    const cut = JSON.stringify({ frase: 'a'.repeat(6_000) }).slice(0, 4_000);
    expect(read([byAtlas(cut)]).items[0].details).toEqual([
      'Envió un texto demasiado largo para mostrarlo',
    ]);
  });
});

describe('a change', () => {
  const toCash = changed({}, { plataforma_pago: 'Efectivo' });
  const withNote = changed(
    { plataforma_pago: 'Efectivo' },
    { detalle1: 'Viaje a Roma' },
    { id: '3' },
  );

  it('counts and lists each one', () => {
    const one = read([byAtlas(SENT), toCash]);
    expect(one.summary).toBe('Atlas · 1 cambio');
    expect(one.items.slice(1)).toEqual([
      {
        title: 'Tú lo cambiaste',
        when: '26 dic, 20:14',
        details: ['Plataforma de pago: Revolut → Efectivo'],
      },
    ]);

    const two = read([byAtlas(SENT), toCash, withNote]);
    expect(two.summary).toBe('Atlas · 2 cambios');
    expect(two.items[2].details).toEqual(['Nota: — → Viaje a Roma']);
  });

  it('gives every item its own key', () => {
    const { items } = historyText(
      { created_at: SAVED_AT, lines: [toCash, withNote] },
      OPTIONS,
    );
    expect(new Set(items.map((item) => item.key)).size).toBe(3);
  });

  it('says when the entry stopped waiting', () => {
    expect(
      readChange(
        { cantidad: 12, origen: WAITING },
        { cantidad: 21.4, origen: 'agente' },
      ),
    ).toEqual(['Cantidad: 12,00 € → 21,40 €', 'Ya no espera revisión']);
  });

  it('does not say so while it still waits at 0 €', () => {
    expect(
      readChange({ cantidad: 0, origen: WAITING }, { detalle1: '1.200 JPY' }),
    ).toEqual(['Nota: — → 1.200 JPY']);
  });

  it('shows the whole payment on the shared account', () => {
    expect(
      readChange(
        { plataforma_pago: 'Joyntlanda', cantidad: 20 },
        { cantidad: 25 },
      ),
    ).toEqual(['Importe total: 40,00 € → 50,00 €']);
  });

  it('lists only the account when the whole payment stays', () => {
    expect(
      readChange(
        { cantidad: 40 },
        { plataforma_pago: 'Joyntlanda', cantidad: 20 },
      ),
    ).toEqual(['Plataforma de pago: Revolut → Joyntlanda']);
  });

  it('takes the label of the amount from the side after', () => {
    expect(
      readChange(
        { plataforma_pago: 'Joyntlanda', cantidad: 20 },
        { plataforma_pago: 'Revolut', cantidad: 30 },
      ),
    ).toEqual([
      'Cantidad: 40,00 € → 30,00 €',
      'Plataforma de pago: Joyntlanda → Revolut',
    ]);
  });

  it('shows the day and the time as the form does', () => {
    expect(
      readChange(
        { fecha: '2026-12-25T00:00:00+00:00' },
        { fecha: '2026-12-24T17:30:00+00:00' },
      ),
    ).toEqual(['Fecha: 25 dic → 24 dic', 'Hora: 00:00 → 18:30']);
  });

  it('gives the year of a day in another year', () => {
    expect(readChange({}, { fecha: '2025-12-26T12:05:00+00:00' })).toEqual([
      'Fecha: 26 dic → 26 dic 2025',
    ]);
  });

  it('shows tags and dato', () => {
    expect(
      readChange(
        { tags: ['viaje'] },
        { tags: ['viaje', 'roma'], dato_valor: 45.2, dato_unidad: 'L' },
      ),
    ).toEqual(['Etiquetas: viaje → viaje, roma', 'Dato: — → 45,2 L']);
  });

  it('lists the fields in the order of the form', () => {
    expect(
      readChange(
        {},
        {
          cantidad: 20,
          accion: 'Ingreso',
          que: 'Peaje',
          tipo: 'Viajes',
          plataforma_pago: 'Efectivo',
          quien: 'Marta',
          fecha: '2026-12-25T17:30:00+00:00',
          detalle1: 'Ida',
          detalle2: null,
          tags: ['roma'],
          dato_valor: 3,
          dato_unidad: 'km',
        },
      ),
    ).toEqual([
      'Cantidad: 15,00 € → 20,00 €',
      'Acción: Gasto → Ingreso',
      'Qué: Gasolina → Peaje',
      'Categoría: Coche → Viajes',
      'Plataforma de pago: Revolut → Efectivo',
      'Quién: Yo → Marta',
      'Fecha: 26 dic → 25 dic',
      'Hora: 13:05 → 18:30',
      'Nota: — → Ida',
      'Comercio: Repsol → —',
      'Etiquetas: — → roma',
      'Dato: — → 3 km',
    ]);
  });
});

describe('a line where no field reads differently', () => {
  // Recurrentes stored empty texts, where the form stores nothing.
  const before = { detalle1: '', quien: null };
  const after = { detalle1: null, quien: 'Yo' };

  it('is not shown', () => {
    const text = read([created('recurring'), changed(before, after)]);
    expect(text.summary).toBe('Tú');
    expect(text.items).toHaveLength(1);
  });

  it('is a confirmation when the waiting ended', () => {
    const text = read([
      byAtlas(SENT),
      changed({ ...before, origen: WAITING }, { ...after, origen: 'agente' }),
    ]);
    expect(text.summary).toBe('Atlas');
    expect(text.items[1]).toEqual({
      title: 'Tú lo confirmaste',
      when: '26 dic, 20:14',
      details: [],
    });
  });
});

it('a confirmation is listed and does not count', () => {
  const text = read([
    byAtlas(SENT, { origen: WAITING }),
    changed({ origen: WAITING }, { origen: 'agente' }, { action: 'confirmed' }),
  ]);
  expect(text.summary).toBe('Atlas');
  expect(text.items[1]).toEqual({
    title: 'Tú lo confirmaste',
    when: '26 dic, 20:14',
    details: [],
  });
});

it('names an agent that changes or confirms', () => {
  const atlas = { via: 'agent', actor_name: 'Atlas' } as const;
  const { items } = read([
    created('app'),
    changed({ origen: WAITING }, { cantidad: 20 }, atlas),
    changed(
      { origen: WAITING },
      { origen: 'agente' },
      { ...atlas, id: '3', action: 'confirmed' },
    ),
  ]);
  expect(items.map((item) => item.title)).toEqual([
    'Tú lo creaste',
    'Atlas lo cambió',
    'Atlas lo confirmó',
  ]);
});

it('skips a line of a deleted entry', () => {
  const text = read([
    created('app'),
    changed({}, {}, { action: 'deleted', after: null }),
  ]);
  expect(text.summary).toBe('Tú');
  expect(text.items).toHaveLength(1);
});

describe('an entry from before the history', () => {
  const NOVEMBER = '2026-11-12T10:00:00.000Z';
  const first = { title: 'Creado el 12 nov 2026', when: '', details: [] };

  it('says when it was made', () => {
    expect(read([], NOVEMBER)).toEqual({
      summary: 'Creado el 12 nov 2026',
      items: [first],
    });
  });

  it('says only the count when it changed', () => {
    const text = read([changed({}, { cantidad: 20 })], NOVEMBER);
    expect(text.summary).toBe('1 cambio');
    expect(text.items).toHaveLength(2);
    expect(text.items[0]).toEqual(first);
    expect(text.items[1].title).toBe('Tú lo cambiaste');
  });

  it('has a text without a date too', () => {
    expect(read([], null)).toEqual({
      summary: 'Creado antes de este historial',
      items: [
        { title: 'Creado antes de este historial', when: '', details: [] },
      ],
    });
  });
});
