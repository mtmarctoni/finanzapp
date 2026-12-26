/** @jest-environment node */

import { getServerSession } from 'next-auth';
import { renderToStaticMarkup } from 'react-dom/server';

import CapturesPage from '@/app/records/captures/page';
import type { CaptureRow } from '@/components/captures/capture-list';
import { listCaptures, type CaptureEntry } from '@/lib/captures/repo';

jest.mock('next-auth');
jest.mock('next/navigation', () => ({
  redirect: jest.fn(),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/lib/captures/repo', () => ({ listCaptures: jest.fn() }));

/** `mock` prefix: jest only lets a hoisted factory use such variables. */
const mockRows: { pending: CaptureRow[]; recent: CaptureRow[] } = {
  pending: [],
  recent: [],
};
jest.mock('@/components/captures/capture-list', () => ({
  CaptureList: ({ pending, recent }: typeof mockRows) => {
    mockRows.pending = pending;
    mockRows.recent = recent;
    return null;
  },
}));

const ENTRY: CaptureEntry = {
  id: 'e-1',
  fecha: '2026-12-06T13:32:00.000Z',
  tipo: 'Comida',
  accion: 'Gasto',
  que: 'Supermercado',
  plataforma_pago: 'Revolut',
  cantidad: 43.2,
  detalle1: '',
  detalle2: 'Mercadona',
  quien: 'Yo',
  origen: 'captura_revisar',
  confianza: 0.95,
  created_at: '2026-12-06T13:40:00.000Z',
  creado_por: null,
};

// next-auth only loads in the node environment, so the page renders to HTML.
async function rowOf(entry: Partial<CaptureEntry>): Promise<CaptureRow> {
  (listCaptures as jest.Mock).mockResolvedValue({
    pending: [{ ...ENTRY, ...entry }],
    recent: [],
  });
  renderToStaticMarkup(await CapturesPage());
  return mockRows.pending[0];
}

async function recentRowOf(entry: Partial<CaptureEntry>): Promise<CaptureRow> {
  (listCaptures as jest.Mock).mockResolvedValue({
    pending: [],
    recent: [{ ...ENTRY, ...entry }],
  });
  renderToStaticMarkup(await CapturesPage());
  return mockRows.recent[0];
}

beforeEach(() => {
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'u-1' } });
});

describe('Registros > Capturas: the rows', () => {
  it('titles a capture with its shop', async () => {
    expect(await rowOf({})).toMatchObject({
      comercio: 'Mercadona',
      que: 'Supermercado',
      reasons: [],
      original: null,
      notas: [],
    });
  });

  it('titles an older capture with Qué, and does not repeat it', async () => {
    expect(
      await rowOf({
        que: 'Mercadona',
        detalle2: 'Importe original: 12,00 USD',
        origen: 'captura_revisar:m',
      }),
    ).toMatchObject({
      comercio: 'Mercadona',
      que: null,
      reasons: ['Comprueba el importe en euros'],
      notas: ['Importe original: 12,00 USD'],
    });
  });

  it('drops a Qué that is the shop in other letters', async () => {
    expect(
      await rowOf({ que: 'FRUTERIA PACO', detalle2: 'Frutería Paco' }),
    ).toMatchObject({ comercio: 'Frutería Paco', que: null });
  });

  it('shows the notes of the app, never the description', async () => {
    const row = await rowOf({
      cantidad: 20,
      detalle1: 'Cena joyntlanda · mitad de 40,00 €',
      origen: 'captura_revisar:s',
    });
    expect(row.notas).toEqual(['mitad de 40,00 €']);
    expect(row.reasons).toEqual(['Cuenta compartida: guardada la mitad']);
  });

  it('heads a capture without euros with its original amount, once', async () => {
    expect(
      await rowOf({
        cantidad: '0.00' as unknown as number,
        detalle1: 'Importe original: 1.500,00 JPY',
        origen: 'captura_revisar:mn',
      }),
    ).toMatchObject({
      cantidad: 0,
      original: '1.500,00 JPY',
      notas: [],
      reasons: ['Falta el importe en euros', 'Comercio nuevo'],
    });
  });

  it('says that a capture is one, not which phone sent it', async () => {
    for (const creado_por of ['iPhone', null]) {
      expect(await rowOf({ creado_por })).toMatchObject({
        desde: 'Desde una captura',
      });
    }
  });

  it('names the agent that saved an entry', async () => {
    const entry = { origen: 'agente_revisar:n', creado_por: 'Atlas' };
    expect(await rowOf(entry)).toMatchObject({ desde: 'Desde Atlas' });
    expect(await recentRowOf({ ...entry, origen: 'agente' })).toMatchObject({
      desde: 'Desde Atlas',
    });
  });

  it('says that an agent saved it before names were kept, and shows its note', async () => {
    expect(
      await rowOf({
        origen: 'agente_revisar:in',
        cantidad: 0,
        detalle1: '1.200 JPY',
      }),
    ).toMatchObject({
      desde: 'Desde un agente',
      reasons: ['Falta el importe', 'Comercio nuevo'],
      notas: ['1.200 JPY'],
      original: null,
    });
  });

  it('shows no note for an agent entry without one', async () => {
    for (const detalle1 of [null, '', '  ']) {
      expect(
        (await rowOf({ origen: 'agente_revisar:n', detalle1 })).notas,
      ).toEqual([]);
    }
  });

  it('shows a note like one of the app whole, and not as the amount', async () => {
    expect(
      await rowOf({
        origen: 'agente_revisar:i',
        cantidad: 0,
        detalle1: 'Importe original: 1.200,00 JPY',
      }),
    ).toMatchObject({
      original: null,
      notas: ['Importe original: 1.200,00 JPY'],
    });
  });

  it('knows the half of an agent entry by its payment method', async () => {
    const row = await rowOf({
      origen: 'agente_revisar:s',
      plataforma_pago: 'Joyntlanda',
      cantidad: 20,
      detalle1: null,
    });
    expect(row.reasons).toEqual(['Cuenta compartida: guardada la mitad']);
  });

  it('says where a finished row came from too', async () => {
    expect(await recentRowOf({ origen: 'agente' })).toMatchObject({
      desde: 'Desde un agente',
      reasons: [],
    });
    expect(await recentRowOf({ origen: 'captura' })).toMatchObject({
      desde: 'Desde una captura',
    });
  });

  it('names both sources on top', async () => {
    (listCaptures as jest.Mock).mockResolvedValue({ pending: [], recent: [] });
    expect(renderToStaticMarkup(await CapturesPage())).toContain(
      'Movimientos guardados desde capturas de tu banco o por un agente. Los de «Por revisar» esperan hasta que los confirmes o los edites.',
    );
  });
});
