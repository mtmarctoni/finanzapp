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
const mockRows: { pending: CaptureRow[] } = { pending: [] };
jest.mock('@/components/captures/capture-list', () => ({
  CaptureList: ({ pending }: { pending: CaptureRow[] }) => {
    mockRows.pending = pending;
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
});
