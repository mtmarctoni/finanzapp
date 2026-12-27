/**
 * @jest-environment node
 */
import { getServerSession } from 'next-auth';
import * as XLSX from 'xlsx';

import { GET } from '@/app/api/export/route';
import { exportEntries } from '@/lib/entries/repo';

// Bare automock, auth route not mocked: see __tests__/api/parse-receipt.test.ts.
jest.mock('next-auth');
jest.mock('@/lib/entries/repo', () => ({ exportEntries: jest.fn() }));

describe('GET /api/export', () => {
  beforeEach(() => {
    (getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'user-1' },
    });
    (exportEntries as jest.Mock).mockResolvedValue([
      {
        id: 'e1',
        fecha: '2026-12-01T10:00:00.000Z',
        tipo: 'Coche',
        accion: 'Gasto',
        que: 'Gasolina',
        plataforma_pago: 'Tarjeta',
        // Postgres gives a text. A Spanish Excel reads "6.255" as 6255.
        cantidad: '6.255',
        detalle1: 'Depósito lleno',
        detalle2: 'Repsol',
        quien: '',
        tags: ['GSX', 'Viaje'],
        dato_valor: '172.5',
        dato_unidad: 'km',
      },
    ]);
  });

  it('passes several tags and the match mode through', async () => {
    await GET(
      new Request('http://localhost/api/export?tag=A&tag=B&tagMatch=any'),
    );

    expect(exportEntries).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ['A', 'B'], tagMatch: 'any' }),
      'user-1',
    );
  });

  it('passes the tag filter through and writes the new columns', async () => {
    const response = await GET(
      new Request(
        'http://localhost/api/export?tag=GSX&search=gas&accion=Gasto',
      ),
    );

    expect(exportEntries).toHaveBeenCalledWith(
      {
        search: 'gas',
        accion: 'Gasto',
        from: '',
        to: '',
        tags: ['GSX'],
        tagMatch: 'all',
      },
      'user-1',
    );
    const workbook = XLSX.read(Buffer.from(await response.arrayBuffer()));
    const [row] = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets.Finanzas,
    );
    expect(Object.keys(row)).toEqual([
      'Fecha',
      'Tipo',
      'Acción',
      'Qué',
      'Plataforma pago',
      'Cantidad',
      'Nota',
      'Comercio',
      'Etiquetas',
      'Dato',
      'Unidad',
      'Quién',
    ]);
    expect(row).toMatchObject({
      Cantidad: 6.255,
      Nota: 'Depósito lleno',
      Comercio: 'Repsol',
      Etiquetas: 'GSX, Viaje',
      Dato: 172.5,
      Unidad: 'km',
    });
  });
});
