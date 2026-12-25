import { toAgentEntry } from '@/lib/agent/entry';
import type { StoredEntry } from '@/lib/agent/repo';
import { agentEntrySchema } from '@/lib/agent/schema';

/** As the driver gives it: dates as `Date`, NUMERIC as text. */
const STORED: StoredEntry = {
  id: 'e-1',
  fecha: new Date('2026-12-25T17:30:00Z'),
  tipo: 'Comida',
  accion: 'Gasto',
  que: 'Supermercado',
  plataforma_pago: 'Revolut',
  cantidad: '43.20',
  detalle1: null,
  detalle2: 'Mercadona',
  quien: 'Yo',
  tags: ['viaje'],
  dato_valor: '45.2',
  dato_unidad: 'L',
  origen: 'agente',
};

const entry = (change: Partial<StoredEntry> = {}) =>
  agentEntrySchema.parse(toAgentEntry({ ...STORED, ...change }));

describe('toAgentEntry', () => {
  it('has the names of a request', () => {
    expect(entry()).toEqual({
      id: 'e-1',
      importe: 43.2,
      comercio: 'Mercadona',
      categoria: 'Comida > Supermercado',
      pago: 'Revolut',
      dia: '2026-12-25',
      hora: '18:30',
      accion: 'Gasto',
      nota: null,
      etiquetas: ['viaje'],
      dato: { valor: 45.2, unidad: 'L' },
      quien: 'Yo',
      por_revisar: false,
      motivos: [],
    });
  });

  it('gives the whole payment and the half of the owner', () => {
    expect(
      entry({ plataforma_pago: 'Joyntlanda', cantidad: '6.255' }),
    ).toMatchObject({ importe: 12.51, mi_parte: 6.255 });
    expect(entry({ detalle1: 'Con joyntlanda', cantidad: '20' })).toMatchObject(
      { importe: 40, mi_parte: 20 },
    );
  });

  it('does not double money that came in on the shared account', () => {
    const income = entry({ plataforma_pago: 'Joyntlanda', accion: 'Ingreso' });
    expect(income.importe).toBe(43.2);
    expect(income).not.toHaveProperty('mi_parte');
  });

  it('gives null, not 0, for an amount that is not known', () => {
    expect(entry({ cantidad: '0', origen: 'agente_revisar:i' })).toMatchObject({
      importe: null,
      por_revisar: true,
      motivos: ['Falta el importe'],
    });
    const shared = entry({
      cantidad: '0',
      plataforma_pago: 'Joyntlanda',
      origen: 'agente_revisar:i',
    });
    expect(shared.importe).toBeNull();
    expect(shared).not.toHaveProperty('mi_parte');
  });

  it('says why a capture waits, also with no reason', () => {
    expect(entry({ origen: 'captura_revisar' })).toMatchObject({
      por_revisar: true,
      motivos: [],
    });
    expect(
      entry({ origen: 'captura_revisar:sd', plataforma_pago: 'Joyntlanda' }),
    ).toMatchObject({
      motivos: ['Cuenta compartida: guardada la mitad', 'Posible duplicado'],
    });
  });

  it('gives the day and time in Madrid, and no time for a day without one', () => {
    expect(entry({ fecha: '2026-12-24T00:00:00.000Z' })).toMatchObject({
      dia: '2026-12-24',
      hora: null,
    });
    expect(entry({ fecha: '2026-07-01T07:05:00Z' })).toMatchObject({
      dia: '2026-07-01',
      hora: '09:05',
    });
  });

  it('gives null for what is not there, and "Yo" for a missing payer', () => {
    expect(
      entry({
        detalle1: '',
        detalle2: '365',
        quien: null,
        tags: null,
        dato_valor: null,
        dato_unidad: null,
        origen: null,
      }),
    ).toMatchObject({
      nota: null,
      comercio: null,
      quien: 'Yo',
      etiquetas: [],
      dato: null,
      por_revisar: false,
    });
  });
});
