import {
  duplicateMessage,
  invalidImageMessage,
  rateLimitedMessage,
  reviewMessage,
  savedMessage,
  unreadableMessage,
} from '@/lib/captures/messages';

const TODAY = '2026-12-06';
const ENTRY = {
  accion: 'Gasto',
  que: 'Mercadona',
  cantidad: 43.2,
  tipo: 'Supermercado',
  dia: TODAY,
};

describe('capture messages', () => {
  it('says what was saved, without the date when it is today', () => {
    expect(savedMessage(ENTRY, TODAY)).toBe(
      'Guardado: 43,20 € en Mercadona (Supermercado).',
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
        { ...ENTRY, accion: 'Ingreso', que: 'Zalando', cantidad: 30 },
        TODAY,
      ),
    ).toBe('Guardado: ingreso de 30,00 € de Zalando (Supermercado).');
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

  it('explains each upload problem', () => {
    expect(invalidImageMessage(413)).toContain('JPEG');
    expect(invalidImageMessage(415)).toContain('no es una imagen');
    expect(invalidImageMessage(400)).toContain('campo image');
  });

  it('never uses a non-breaking space a notification may garble', () => {
    expect(savedMessage(ENTRY, TODAY)).not.toMatch(/ | /);
  });
});
