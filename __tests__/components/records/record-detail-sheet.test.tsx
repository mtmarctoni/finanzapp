import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { use, useState } from 'react';

import { RecordDetailSheet } from '@/components/records/record-detail-sheet';
import { takesKeys } from '@/components/shortcuts/targets';
import { formatCurrency } from '@/lib/utils';
import type { Entry } from '@/types/finance';

const mockGoTo = jest.fn();
jest.mock('@/components/shortcuts/page-change', () => ({
  useGoTo: () => mockGoTo,
  GoLink: ({ children, ...props }: React.ComponentProps<'a'>) => (
    <a {...props} data-go-link>
      {children}
    </a>
  ),
}));

/** The history never arrives here: `record-history.test.tsx` is about it. */
jest.mock('@/lib/data', () => ({
  getEntryHistory: jest.fn(async () => await new Promise(() => {})),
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

function renderSheet(
  entry: Partial<Entry>,
  onOpenChange = jest.fn(),
  beside: React.ReactNode = null,
  onRepeat = jest.fn(),
) {
  render(
    <>
      {beside}
      <RecordDetailSheet
        entry={{ ...base, ...entry }}
        onOpenChange={onOpenChange}
        onDuplicate={jest.fn()}
        onRepeat={onRepeat}
        onDelete={jest.fn()}
      />
    </>,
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
    const link = tags.getByRole('link', { name: 'GSX' });
    expect(link).toHaveAttribute('href', '/records?tag=GSX');
    expect(link).toHaveAttribute('data-go-link');
    expect(tags.getByRole('link', { name: 'Viaje & co #2' })).toHaveAttribute(
      'href',
      `/records?tag=${encodeURIComponent('Viaje & co #2')}`,
    );

    fireEvent.click(link);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ['edit', 'Editar entrada e1'],
    ['duplicate', 'Duplicar entrada e1'],
    ['delete', 'Eliminar'],
  ])('marks the button that does "%s" for the keyboard', (mark, name) => {
    renderSheet({});

    expect(screen.getByRole('button', { name })).toHaveAttribute(
      'data-shortcut',
      mark,
    );
  });

  it('reaches all its buttons with Tab in Safari', () => {
    renderSheet({});
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAttribute('tabindex', '0');
    }

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAttribute('tabindex', '0');
    }
  });

  it('has the history first of all its buttons', () => {
    renderSheet({});
    const names = screen
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(names).toEqual([
      'Historial',
      'Editar',
      'Duplicar',
      'Se repite',
      'Eliminar',
      'Cerrar',
    ]);
  });

  it('gives no more keys to its buttons once Editar was pressed', async () => {
    const never = new Promise<null>(() => {});
    function EditPage() {
      const [page, setPage] = useState<Promise<null> | null>(null);
      mockGoTo.mockImplementation(() => setPage(never));
      return page && use(page);
    }
    renderSheet({}, undefined, <EditPage />);
    const copy = screen.getByRole('button', { name: 'Duplicar entrada e1' });
    expect(takesKeys(copy)).toBe(true);

    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Editar entrada e1' }),
      ),
    );
    expect(mockGoTo.mock.calls).toEqual([['/edit/e1']]);
    expect(takesKeys(copy)).toBe(false);
  });

  it('takes the search along to the edit page, to come back to it', () => {
    window.history.pushState(null, '', '/records?page=2');
    renderSheet({});

    fireEvent.click(screen.getByRole('button', { name: 'Editar entrada e1' }));
    expect(mockGoTo).toHaveBeenLastCalledWith('/edit/e1?volver=%3Fpage%3D2');
    window.history.pushState(null, '', '/');
  });

  it('offers "Se repite"', () => {
    const onRepeat = jest.fn();
    renderSheet({}, undefined, null, onRepeat);
    expect(
      screen.queryByText('Pago recurrente', { selector: 'dt' }),
    ).not.toBeInTheDocument();

    const repeat = screen.getByRole('button', { name: 'Se repite' });
    expect(repeat.parentElement?.children).toHaveLength(4);
    expect(repeat).not.toHaveAttribute('data-shortcut');
    fireEvent.click(repeat);
    expect(onRepeat.mock.calls).toEqual([[base]]);
  });

  it('names the payment instead when there is one', () => {
    const onOpenChange = jest.fn();
    renderSheet(
      { recurrente: { id: 'r1', texto: 'Cada año, 14 mar' } },
      onOpenChange,
    );

    expect(
      screen.queryByRole('button', { name: 'Se repite' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Eliminar' }).parentElement?.children,
    ).toHaveLength(3);

    const link = within(field('Pago recurrente')).getByRole('link', {
      name: 'Cada año, 14 mar',
    });
    expect(link).toHaveAttribute('href', '/recurring/all?pago=r1');
    expect(link).toHaveAttribute('data-go-link');
    fireEvent.click(link);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('asks before a delete, with no button that a second delete key presses', () => {
    const sheet = renderSheet({});
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));

    expect(sheet.querySelector('[data-shortcut="delete"]')).toBeNull();
    const cancel = screen.getByRole('button', { name: 'Cancelar' });
    expect(cancel).toHaveFocus();
    // Safari skips a button without a tabindex.
    expect(cancel).toHaveAttribute('tabindex', '0');
    expect(
      screen.getByRole('button', { name: 'Eliminar entrada e1' }),
    ).toHaveAttribute('tabindex', '0');
  });
});
