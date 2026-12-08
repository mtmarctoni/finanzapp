import { fireEvent, render, screen, within } from '@testing-library/react';

import { RecordDetailSheet } from '@/components/records/record-detail-sheet';
import { formatCurrency } from '@/lib/utils';
import type { Entry } from '@/types/finance';

jest.mock('next/navigation', () => ({
  useRouter: jest.fn(() => ({ push: jest.fn() })),
}));

const base: Entry = {
  id: 'e1',
  fecha: '2026-12-01T10:00:00.000Z',
  tipo: 'Coche',
  accion: 'Gasto',
  que: 'Gasolina',
  plataforma_pago: 'Tarjeta',
  cantidad: 60,
  detalle1: 'Depósito lleno',
  detalle2: 'Repsol',
  quien: 'Yo',
  tags: [],
  dato_valor: null,
  dato_unidad: null,
  pago: null,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
};

function renderSheet(entry: Partial<Entry>, onOpenChange = jest.fn()) {
  render(
    <RecordDetailSheet
      entry={{ ...base, ...entry }}
      onOpenChange={onOpenChange}
      onDuplicate={jest.fn()}
      onDelete={jest.fn()}
    />,
  );
  return screen.getByRole('dialog');
}

/** formatCurrency as the DOM text reads it, with plain spaces. */
const money = (amount: number) => formatCurrency(amount).replace(/\s/g, ' ');

/** The value next to a label in the sheet's field list. */
function field(label: string) {
  const term = screen.getByText(label, { selector: 'dt' });
  return term.nextElementSibling as HTMLElement;
}

describe('RecordDetailSheet', () => {
  it('labels the free text "Nota" and the merchant "Comercio"', () => {
    renderSheet({});

    expect(field('Nota')).toHaveTextContent('Depósito lleno');
    expect(field('Comercio')).toHaveTextContent('Repsol');
    expect(screen.queryByText(/Detalle/)).not.toBeInTheDocument();
  });

  it('adds no rows for an entry without dato, payments or tags', () => {
    renderSheet({});

    for (const label of ['Dato', 'Pagos', 'Etiquetas']) {
      expect(
        screen.queryByText(label, { selector: 'dt' }),
      ).not.toBeInTheDocument();
    }
  });

  it('shows the dato with its unit', () => {
    renderSheet({ dato_valor: '172', dato_unidad: 'km' });

    expect(field('Dato')).toHaveTextContent('172 km');
  });

  it('shows the payment count and what is left of the plan', () => {
    renderSheet({ pago: { numero: 12, pagado: 424.8, total: 1750 } });

    const pagos = field('Pagos');
    expect(pagos).toHaveTextContent('Pago 12');
    expect(pagos).toHaveTextContent(money(424.8));
    expect(pagos).toHaveTextContent(money(1750));
    expect(pagos).toHaveTextContent('Quedan');
    expect(pagos).toHaveTextContent(money(1325.2));
  });

  it('leaves out "Quedan" when the plan has no total', () => {
    renderSheet({ pago: { numero: 39, pagado: 2000, total: null } });

    expect(field('Pagos')).toHaveTextContent('pagados');
    expect(field('Pagos')).not.toHaveTextContent('Quedan');
  });

  it('links each tag to the list filtered by it and closes the sheet', () => {
    const onOpenChange = jest.fn();
    renderSheet({ tags: ['GSX', 'Viaje & co #2'] }, onOpenChange);

    const tags = within(field('Etiquetas'));
    expect(tags.getByRole('link', { name: 'GSX' })).toHaveAttribute(
      'href',
      '/records?tag=GSX',
    );
    expect(tags.getByRole('link', { name: 'Viaje & co #2' })).toHaveAttribute(
      'href',
      `/records?tag=${encodeURIComponent('Viaje & co #2')}`,
    );

    fireEvent.click(tags.getByRole('link', { name: 'GSX' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
