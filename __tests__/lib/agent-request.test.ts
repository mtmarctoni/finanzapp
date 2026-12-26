import {
  momentOf,
  parseSaveRequest,
  type SaveRequest,
} from '@/lib/agent/request';
import { agentEntrySchema, saveRequestSchema } from '@/lib/agent/schema';

/** A Friday, 18:30 in Madrid. */
const NOW = new Date('2026-12-25T17:30:00Z');

const NOTHING_SENT: SaveRequest = {
  importe: null,
  comercio: '',
  categoria: '',
  pago: '',
  dia: null,
  hora: null,
  accion: 'Gasto',
  nota: '',
  etiquetas: [],
  dato: null,
  quien: '',
  dudoso: false,
};

const FIELDS =
  'importe, comercio, categoria, pago, dia, hora, accion, nota, etiquetas, dato, quien, dudoso, frase';

const parse = (body: unknown, now = NOW) => parseSaveRequest(body, now);

describe('parseSaveRequest', () => {
  it('keeps what was sent and nothing else', () => {
    expect(
      parse({ importe: 3, comercio: ' Bar  Luna ', pago: 'Revolut' }),
    ).toEqual({
      ok: true,
      value: {
        ...NOTHING_SENT,
        importe: 3,
        comercio: 'Bar Luna',
        pago: 'Revolut',
      },
    });
  });

  it('keeps every field', () => {
    const all = {
      importe: 43.2,
      comercio: 'Repsol',
      categoria: 'Coche > Gasolina',
      pago: 'Tarjeta',
      dia: '2026-12-24',
      hora: '09:05',
      accion: 'Ingreso',
      nota: 'Para el viaje',
      etiquetas: ['viaje'],
      dato: { valor: 45.2, unidad: 'L' },
      quien: 'Marta',
      dudoso: true,
    };
    expect(parse(all)).toEqual({ ok: true, value: all });
    expect(parse({ ...all, hora: '9:05' })).toEqual({ ok: true, value: all });
  });

  it('takes an entry that was read and is sent back whole', () => {
    const read = {
      id: 'e-1',
      importe: 40,
      mi_parte: 20,
      comercio: null,
      categoria: 'Coche > Gasolina',
      pago: 'Joyntlanda',
      dia: '2026-12-24',
      hora: null,
      accion: 'Gasto',
      nota: '',
      etiquetas: [],
      dato: null,
      quien: 'Yo',
      por_revisar: true,
      motivos: ['Fecha dudosa'],
    };
    expect(agentEntrySchema.parse(read)).toEqual(read);
    expect(parse(read)).toMatchObject({
      ok: true,
      value: { importe: 40, comercio: '', hora: null, dato: null },
    });
  });

  it.each(['15 euros de gasolina en Repsol', 'x'.repeat(6_000)])(
    'takes a phrase of any length, and leaves it out of the purchase',
    (frase) => {
      const parsed = parse({ importe: 15, comercio: 'Repsol', frase });
      expect(parsed).toEqual({
        ok: true,
        value: { ...NOTHING_SENT, importe: 15, comercio: 'Repsol' },
      });
      expect(parsed).not.toHaveProperty('value.frase');
    },
  );

  it('drops blanks inside the tags and the dato', () => {
    expect(
      parse({
        importe: 3,
        etiquetas: [' mi  viaje ', '', null],
        dato: { valor: null, unidad: ' ' },
      }),
    ).toMatchObject({
      ok: true,
      value: { etiquetas: ['mi viaje'], dato: null },
    });
  });

  it.each([
    [{ cantidad: 15, comercio: 'Repsol' }, 'cantidad'],
    [[{ importe: 3 }], undefined],
    [{ entries: [] }, undefined],
    [null, 'importe'],
    ['15 euros', 'importe'],
    [{ nota: 'pan' }, 'importe'],
    [{ importe: 0 }, 'importe'],
    [{ importe: 50_000.01 }, 'importe'],
    [{ importe: 3.333 }, 'importe'],
    [{ importe: '15' }, 'importe'],
    [{ importe: 3, comercio: '365' }, 'comercio'],
    [{ importe: 3, comercio: 'x'.repeat(256) }, 'comercio'],
    [{ importe: 3, categoria: 7 }, 'categoria'],
    [{ importe: 3, pago: 'x'.repeat(256) }, 'pago'],
    [{ importe: 3, dia: '2026-02-30' }, 'dia'],
    [{ importe: 3, dia: '2026-12-26' }, 'dia'],
    [{ importe: 3, hora: '25:00' }, 'hora'],
    [{ importe: 3, accion: 'Inversión' }, 'accion'],
    [{ importe: 3, etiquetas: 'viaje' }, 'etiquetas'],
    [{ importe: 3, etiquetas: ['x'.repeat(41)] }, 'etiquetas'],
    [{ importe: 3, dato: { valor: 45.2 } }, 'dato'],
    [{ importe: 3, dato: { valor: 45.2, unidad: 'L', otro: 1 } }, 'dato'],
    [{ importe: 3, quien: 1 }, 'quien'],
    [{ importe: 3, dudoso: 'sí' }, 'dudoso'],
    [{ importe: 3, frase: 3 }, 'frase'],
  ])('refuses %j and names the field', (body, field) => {
    expect(parse(body)).toMatchObject({
      ok: false,
      refusal: {
        field,
        message: expect.stringContaining('No se ha guardado nada.'),
      },
    });
  });

  it.each([
    [
      { cantidad: 15 },
      `No conozco el campo «cantidad». No se ha guardado nada. Usa estos: ${FIELDS}.`,
    ],
    [
      [{ importe: 3 }],
      'Envía una petición por cada compra, no una lista. No se ha guardado nada.',
    ],
    [
      {},
      'Falta la compra: envía al menos «importe», «comercio» o «categoria». No se ha guardado nada.',
    ],
    [
      { importe: 0 },
      '«importe» debe ser un número mayor que 0 y como mucho 50000, con dos decimales como máximo. No se ha guardado nada. Si no lo sabes, no lo envíes.',
    ],
    [
      { importe: 3, nota: 5 },
      '«nota» debe ser un texto de 255 letras como mucho. No se ha guardado nada.',
    ],
    [
      { importe: 3, frase: 3 },
      '«frase» debe ser un texto. No se ha guardado nada.',
    ],
    [
      { importe: 3, dia: '2026-12-26' },
      'El 2026-12-26 aún no ha llegado. No se ha guardado nada. En Madrid hoy es 2026-12-25.',
    ],
  ])('says what is wrong with %j', (body, message) => {
    expect(parse(body)).toMatchObject({ refusal: { message } });
  });

  it('gives the two values of accion', () => {
    expect(parse({ importe: 3, accion: 'Compra' })).toMatchObject({
      refusal: { allowed: ['Gasto', 'Ingreso'] },
    });
  });

  it('answers an unknown field first, then the first field of the list', () => {
    const wrong = { dudoso: 1, hora: 'x', importe: 'y' };
    expect(parse({ ...wrong, precio: 3 })).toMatchObject({
      refusal: { field: 'precio' },
    });
    expect(parse(wrong)).toMatchObject({ refusal: { field: 'importe' } });
  });

  it('takes every amount in whole cents', () => {
    for (let cents = 1; cents <= 200_000; cents += 7) {
      expect(saveRequestSchema.shape.importe.safeParse(cents / 100)).toEqual({
        success: true,
        data: cents / 100,
      });
    }
    expect(parse({ importe: 50_000 }).ok).toBe(true);
  });

  it('refuses ten to twelve said just after midnight, until the day is sent', () => {
    const later = new Date('2026-12-25T23:05:00Z'); // 00:05 in Madrid, the 26th
    expect(parse({ importe: 20, hora: '23:50' }, later)).toEqual({
      ok: false,
      refusal: {
        field: 'hora',
        message:
          'Las 23:50 de hoy aún no han llegado. No se ha guardado nada. Si fue ayer, envía también «dia».',
      },
    });
    expect(
      parse({ importe: 20, hora: '23:50', dia: '2026-12-25' }, later).ok,
    ).toBe(true);
  });

  it('lets a clock run ten minutes ahead', () => {
    expect(parse({ importe: 3, hora: '18:40' }).ok).toBe(true);
    expect(parse({ importe: 3, hora: '18:41' }).ok).toBe(false);
    expect(parse({ importe: 3, hora: '18:41', dia: '2026-12-25' }).ok).toBe(
      false,
    );
  });

  it('takes the time of now in the hour that comes twice in October', () => {
    const first = new Date('2026-10-25T00:30:00Z'); // 02:30, still summer time
    expect(parse({ importe: 3, hora: '02:30' }, first).ok).toBe(true);
  });
});

describe('saveRequestSchema', () => {
  it('describes every field and gives an example that it takes', () => {
    expect(Object.keys(saveRequestSchema.shape).join(', ')).toBe(FIELDS);
    for (const field of Object.values(saveRequestSchema.shape)) {
      const { description, examples } = field.meta() ?? {};
      expect(description).toBeTruthy();
      expect(examples).toHaveLength(1);
      expect(field.safeParse((examples as unknown[])[0]).success).toBe(true);
    }
  });
});

describe('momentOf', () => {
  it('fills in the day and the time', () => {
    expect(momentOf(NOTHING_SENT, NOW)).toEqual({
      dia: '2026-12-25',
      hora: '18:30',
    });
    expect(momentOf({ ...NOTHING_SENT, dia: '2026-12-24' }, NOW)).toEqual({
      dia: '2026-12-24',
      hora: null,
    });
  });

  it('keeps the time that was sent', () => {
    expect(
      momentOf({ ...NOTHING_SENT, dia: '2026-12-24', hora: '09:05' }, NOW),
    ).toEqual({ dia: '2026-12-24', hora: '09:05' });
  });

  it('uses the new day just after midnight in Madrid', () => {
    expect(momentOf(NOTHING_SENT, new Date('2026-12-25T23:05:00Z'))).toEqual({
      dia: '2026-12-26',
      hora: '00:05',
    });
  });
});
