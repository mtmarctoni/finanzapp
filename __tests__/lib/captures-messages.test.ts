import {
  dailyLimitMessage,
  describeEntry,
  duplicateMessage,
  invalidImageMessage,
  rateLimitedMessage,
  reasonWords,
  reviewMessage,
  savedMessage,
  unreadableMessage,
} from '@/lib/captures/messages';

const TODAY = '2026-12-06';
const ENTRY = {
  accion: 'Gasto',
  que: 'Supermercado',
  detalle2: 'Mercadona' as string | null,
  plataforma_pago: 'Revolut',
  cantidad: 43.2,
  dia: TODAY,
};

describe('describeEntry', () => {
  it('names the amount, the shop and the day', () => {
    expect(describeEntry({ ...ENTRY, dia: '2026-12-05' }, TODAY)).toBe(
      '43,20 € en Mercadona, ayer',
    );
  });

  it('describes an entry without an amount', () => {
    expect(
      describeEntry({ ...ENTRY, cantidad: 0, sinImporte: true }, TODAY),
    ).toBe('sin importe en Mercadona');
    expect(
      describeEntry(
        {
          ...ENTRY,
          accion: 'Ingreso',
          detalle2: 'Zalando',
          cantidad: 0,
          sinImporte: true,
        },
        TODAY,
      ),
    ).toBe('ingreso sin importe de Zalando');
  });
});

describe('reasonWords', () => {
  const plain = { sinEuros: false, mitad: false };

  it('joins the reasons in one line', () => {
    expect(reasonWords(['comercio_nuevo', 'categoria'], plain)).toBe(
      'comercio nuevo, comprueba la categoría',
    );
  });

  it('words what is in doubt in an entry from an agent', () => {
    expect(reasonWords(['falta_importe', 'pago', 'agente_dudoso'], plain)).toBe(
      'falta el importe, comprueba la forma de pago, el agente no estaba seguro',
    );
  });

  it('words the shared account by whether the half was stored', () => {
    expect(reasonWords(['compartido'], { ...plain, mitad: true })).toBe(
      'cuenta compartida, guardada la mitad',
    );
  });
});

describe('capture messages', () => {
  it('says what was saved, without the date when it is today', () => {
    expect(savedMessage(ENTRY, TODAY)).toBe(
      'Guardado: 43,20 € en Mercadona (Supermercado, Revolut). Confírmalo en Registros > Capturas.',
    );
  });

  it('names yesterday and older days', () => {
    expect(savedMessage({ ...ENTRY, dia: '2026-12-05' }, TODAY)).toContain(
      'en Mercadona, ayer',
    );
    expect(savedMessage({ ...ENTRY, dia: '2026-11-28' }, TODAY)).toContain(
      'el 28 nov',
    );
  });

  it('words incoming money as an ingreso', () => {
    expect(
      savedMessage(
        { ...ENTRY, accion: 'Ingreso', detalle2: 'Zalando', cantidad: 30 },
        TODAY,
      ),
    ).toBe(
      'Guardado: ingreso de 30,00 € de Zalando (Supermercado, Revolut). Confírmalo en Registros > Capturas.',
    );
  });

  it('names Qué for an older entry whose Comercio holds no shop', () => {
    for (const detalle2 of [null, '', '12', 'Importe original: 12,00 USD']) {
      expect(
        duplicateMessage({ ...ENTRY, que: 'Frutería Paco', detalle2 }, TODAY),
      ).toContain('en Frutería Paco');
    }
  });

  it('says a shop is new, or its category doubtful', () => {
    expect(
      reviewMessage(
        { ...ENTRY, detalle2: 'Frutería Paco' },
        ['comercio_nuevo'],
        TODAY,
      ),
    ).toBe(
      'Guardado para revisar (comercio nuevo): 43,20 € en Frutería Paco. Revísalo en Registros > Capturas.',
    );
    expect(reviewMessage(ENTRY, ['categoria'], TODAY)).toContain(
      'comprueba la categoría',
    );
  });

  it('gives every review reason and where to review', () => {
    const message = reviewMessage(
      { ...ENTRY, cantidad: 0, importe: '12,00 USD' },
      ['duplicado', 'moneda'],
      TODAY,
    );
    expect(message).toContain('puede estar repetido');
    expect(message).toContain('falta el importe en euros');
    expect(message).toContain('Registros > Capturas');
  });

  it('asks to check a euro amount that was stored, not to supply one', () => {
    expect(reviewMessage(ENTRY, ['moneda'], TODAY)).toContain(
      'comprueba el importe en euros',
    );
  });

  it('words the shared-account reason by whether the half was stored', () => {
    expect(
      reviewMessage({ ...ENTRY, mitadDe: 86.4 }, ['compartido'], TODAY),
    ).toContain('guardada la mitad');
    expect(reviewMessage(ENTRY, ['compartido'], TODAY)).toContain(
      'puede ser de la cuenta compartida, guardado entero',
    );
  });

  it('says nothing was added for a duplicate', () => {
    expect(duplicateMessage(ENTRY, TODAY)).toContain('ya estaba guardada');
  });

  it('suggests adding by hand when nothing could be read', () => {
    for (const reason of [
      'no_es_pago',
      'varios_movimientos',
      'sin_importe',
      'sin_comercio',
    ] as const) {
      expect(unreadableMessage(reason)).toMatch(/a mano/);
    }
  });

  it('tells how long to wait when rate limited', () => {
    expect(rateLimitedMessage(42)).toContain('42 s');
  });

  it.each([
    // At 17:20 it would still be 18 seconds too early.
    ['rounded up to the minute', '2026-12-24T16:20:18Z', '17:21'],
    ['as it is on the minute', '2026-12-24T16:20:00Z', '17:20'],
    ['in summer time', '2026-07-24T16:20:00Z', '18:20'],
    ['after midnight', '2026-12-24T23:10:00Z', '00:10'],
  ])(
    'says from what time in Madrid the daily limit has room again, %s',
    (_label, retryAt, time) => {
      expect(dailyLimitMessage(new Date(retryAt))).toBe(
        `Límite diario de capturas alcanzado. Inténtalo a partir de las ${time} o añádelo a mano. No se ha guardado nada.`,
      );
    },
  );

  it('gives no time for the daily limit when there is none', () => {
    expect(dailyLimitMessage(null)).toBe(
      'Límite diario de capturas alcanzado. Inténtalo más tarde o añádelo a mano. No se ha guardado nada.',
    );
  });

  it('explains each upload problem', () => {
    expect(invalidImageMessage(413)).toContain('JPEG');
    expect(invalidImageMessage(415)).toContain('no es una imagen');
    expect(invalidImageMessage(400)).toContain('campo image');
  });

  it('never uses a non-breaking space a notification may garble', () => {
    expect(savedMessage(ENTRY, TODAY)).not.toMatch(/ | /);
  });
});
