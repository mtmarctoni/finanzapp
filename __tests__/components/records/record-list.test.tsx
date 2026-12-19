import { render, screen } from '@testing-library/react';

import { RecordList } from '@/components/records/record-list';
import type { Entry } from '@/types/finance';

const base: Entry = {
  id: 'e1',
  fecha: '2026-12-01T10:00:00.000Z',
  tipo: 'Coche',
  accion: 'Gasto',
  que: 'Gasolina',
  plataforma_pago: 'Tarjeta',
  cantidad: 60,
  detalle1: null,
  detalle2: null,
  quien: 'Yo',
  tags: [],
  dato_valor: null,
  dato_unidad: null,
  pago: null,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
};

function subtitleOf(entry: Partial<Entry>) {
  render(
    <RecordList entries={[{ ...base, ...entry }]} grouped onOpen={jest.fn()} />,
  );
  const title = screen.getByText('Gasolina');
  return title.nextElementSibling as HTMLElement;
}

describe('RecordList row', () => {
  it('keeps the subtitle as it was for a plain entry, without tags', () => {
    expect(subtitleOf({})).toHaveTextContent(/^Coche · Tarjeta$/);
    expect(screen.queryByText('GSX')).not.toBeInTheDocument();
  });

  it('appends the payment number and the dato', () => {
    expect(
      subtitleOf({
        pago: { numero: 12, pagado: 424.8, total: 1750 },
        dato_valor: 172,
        dato_unidad: 'km',
      }),
    ).toHaveTextContent(/^Coche · Tarjeta · Pago 12 · 172 km$/);
  });

  it('shows the tags under the row text, three at most', () => {
    render(
      <RecordList
        entries={[{ ...base, tags: ['a', 'b', 'c', 'd', 'e'] }]}
        grouped
        onOpen={jest.fn()}
      />,
    );
    expect(screen.getByText(/Etiquetas:/)).toBeInTheDocument();
    expect(screen.getByText('c')).toBeInTheDocument();
    expect(screen.queryByText('d')).not.toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('adds nothing to a row without tags', () => {
    render(<RecordList entries={[base]} grouped onOpen={jest.fn()} />);
    expect(screen.queryByText(/Etiquetas:/)).not.toBeInTheDocument();
  });
});
