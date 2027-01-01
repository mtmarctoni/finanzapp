import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';

import FinanceTable from '@/components/finance-table';
import { shortDate } from '@/components/records/record-format';
import { takesKeys } from '@/components/shortcuts/targets';
import { ITEMS_PER_PAGE } from '@/config';
import { notifyEntriesChanged } from '@/hooks/use-entries-changed';
import { UNDO_WINDOW_MS } from '@/hooks/use-pending-delete';
import { useToast } from '@/hooks/use-toast';
import { deleteEntries, duplicateEntry, getFinanceEntries } from '@/lib/data';
import { formatCurrency } from '@/lib/utils';

// Mock the modules
jest.mock('@/lib/data', () => ({
  getFinanceEntries: jest.fn(),
  deleteEntries: jest.fn(),
  duplicateEntry: jest.fn(),
  // The window of a record asks for it.
  getEntryHistory: jest.fn(async () => ({ created_at: null, lines: [] })),
}));

const mockToast = jest.fn(() => ({ dismiss: jest.fn() }));
jest.mock('@/hooks/use-toast', () => ({
  useToast: jest.fn(),
}));

const mockGoTo = jest.fn();
jest.mock('@/components/shortcuts/page-change', () => ({
  useGoTo: () => mockGoTo,
  GoLink: ({ children, ...props }: React.ComponentProps<'a'>) => (
    <a {...props} data-go-link>
      {children}
    </a>
  ),
}));

// The empty state opens the global quick-add sheet
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: jest.fn(), close: jest.fn(), isOpen: false }),
}));

// Mock next-auth
const SIGNED_IN = {
  data: { user: { id: 'test-user' } },
  status: 'authenticated',
};
let mockSession: object = SIGNED_IN;
jest.mock('next-auth/react', () => ({
  useSession: () => mockSession,
  SessionProvider: async ({ children }: { children: React.ReactNode }) =>
    await children,
}));

describe('FinanceTable', () => {
  const mockEntries = {
    data: [
      {
        id: '1',
        fecha: '2023-01-01',
        tipo: 'Ingreso',
        accion: 'Salario',
        que: 'Trabajo',
        plataformaPago: 'Transferencia',
        cantidad: 1000,
        detalle1: 'Nómina de enero',
        detalle2: 'ACME',
        tags: [],
        dato_valor: null,
        dato_unidad: null,
        pago: null,
        quien: 'Yo',
        createdAt: '2023-01-01',
        updatedAt: '2023-01-01',
      },
      {
        id: '2',
        fecha: '2023-01-02',
        tipo: 'Gasto',
        accion: 'Compra',
        que: 'Supermercado',
        plataformaPago: 'Tarjeta',
        cantidad: 50,
        detalle1: null,
        detalle2: null,
        tags: [],
        dato_valor: 3,
        dato_unidad: 'kg',
        pago: { numero: 12, pagado: 600, total: 1200 },
        quien: 'Yo',
        createdAt: '2023-01-02',
        updatedAt: '2023-01-02',
      },
    ],
    totalItems: 2,
    totalPages: 1,
    currentPage: 1,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockSession = SIGNED_IN;
    (useToast as jest.Mock).mockReturnValue({ toast: mockToast });
    // Mock the getFinanceEntries function to return test data
    (getFinanceEntries as jest.Mock).mockResolvedValue(mockEntries);
  });

  afterEach(async () => {
    // A waiting delete lives outside React and would leak into the next
    // test, so let it finish while the fake clock is still installed.
    if ('clock' in setTimeout) {
      await act(async () => {
        jest.runOnlyPendingTimers();
      });
    }
    jest.useRealTimers();
  });

  /** Calls the Deshacer action of the last toast shown. */
  function undoLastToast() {
    const calls = mockToast.mock.calls as unknown as [
      { action: { props: { onClick: () => void } } },
    ][];
    const last = calls.at(-1);
    if (!last) throw new Error('No toast was shown');
    act(() => {
      last[0].action.props.onClick();
    });
  }

  async function passUndoWindow() {
    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
    });
  }

  const first = mockEntries.data[0];
  // Entry 1's accion is 'Salario', which the list reads as an expense: '-'.
  const expectedDescription = `${first.que} · -${formatCurrency(first.cantidad)} · ${shortDate(first.fecha).replaceAll(' ', '\u00a0')}`;

  it('renders the table with entries', async () => {
    render(<FinanceTable />);

    // Wait for the entries to be loaded
    await waitFor(() => {
      expect(getFinanceEntries).toHaveBeenCalled();
    });

    // Check that the table headers are rendered
    expect(screen.getByText('Fecha')).toBeInTheDocument();
    expect(screen.getByText('Tipo')).toBeInTheDocument();
    expect(screen.getByText('Accion')).toBeInTheDocument();
    expect(screen.getByText('Qué')).toBeInTheDocument();
    expect(screen.getByText('Plataforma pago')).toBeInTheDocument();
    expect(screen.getByText('Cantidad')).toBeInTheDocument();
    expect(screen.getByText('Nota')).toBeInTheDocument();
    expect(screen.getByText('Comercio')).toBeInTheDocument();
    expect(screen.getByText('Quién')).toBeInTheDocument();
    expect(screen.queryByText('Acciones')).not.toBeInTheDocument();

    // Check that the entries are rendered
    await waitFor(() => {
      expect(screen.getByText('Salario')).toBeInTheDocument();
      expect(screen.getByText('Compra')).toBeInTheDocument();
    });
  });

  it('renders the Etiquetas and Dato headers', async () => {
    render(<FinanceTable />);

    expect(await screen.findByText('Etiquetas')).toBeInTheDocument();
    expect(screen.getByText('Dato')).toBeInTheDocument();
  });

  it('shows the dato and payment number in their own cell, not in Nota', async () => {
    render(<FinanceTable />);

    const dato = await screen.findByText('3 kg · Pago 12');
    const columns = screen
      .getAllByRole('columnheader')
      .map((th) => th.textContent);
    const cell = dato.closest('td');
    expect(columns[cell?.cellIndex ?? -1]).toBe('Dato');
    expect(screen.getByText('Nómina de enero').closest('td')?.textContent).toBe(
      'Nómina de enero',
    );
  });

  it('keeps the row actions inside the amount cell', async () => {
    render(<FinanceTable />);

    const edit = await screen.findByRole('button', {
      name: 'Editar entrada 1',
    });
    // The amount renders as "-1.000,00 €" (es-ES grouping).
    expect(edit.closest('td')).toHaveTextContent('1.000');
    expect(
      screen.getByRole('button', { name: 'Duplicar entrada 1' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Eliminar entrada 1' }),
    ).toBeInTheDocument();
  });

  it('shows two tag chips as links, then +N', async () => {
    (getFinanceEntries as jest.Mock).mockResolvedValue({
      ...mockEntries,
      data: [
        {
          ...mockEntries.data[0],
          tags: ['piso', 'compartido', 'bcn', 'regalo'],
        },
      ],
    });

    render(<FinanceTable />);

    const tag = await screen.findByRole('link', { name: 'piso' });
    expect(tag).toHaveAttribute('href', '/records?tag=piso');
    expect(tag).toHaveAttribute('data-go-link');
    expect(
      screen.getByRole('link', { name: 'compartido' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'bcn' })).not.toBeInTheDocument();
    expect(screen.getByText('+2')).toHaveAttribute('title', 'bcn, regalo');
  });

  it('does not open the detail sheet when a tag chip is clicked', async () => {
    (getFinanceEntries as jest.Mock).mockResolvedValue({
      ...mockEntries,
      data: [{ ...mockEntries.data[0], tags: ['piso'] }],
    });

    render(<FinanceTable />);

    fireEvent.click(await screen.findByRole('link', { name: 'piso' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('counts a tag as a filter when the list is empty', async () => {
    (getFinanceEntries as jest.Mock).mockResolvedValue({
      data: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: 1,
    });

    render(<FinanceTable searchParams={{ tag: ['GSX', 'Viaje'] }} />);

    expect(await screen.findByText('Sin resultados')).toBeInTheDocument();
  });

  it('handles empty entries', async () => {
    // Mock empty entries
    (getFinanceEntries as jest.Mock).mockResolvedValue({
      data: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: 1,
    });

    render(<FinanceTable />);

    // Wait for the entries to be loaded
    await waitFor(() => {
      expect(getFinanceEntries).toHaveBeenCalled();
    });

    // Check that the empty message is rendered
    expect(
      await screen.findByText(
        'No hay entradas. Añade una nueva entrada para comenzar.',
      ),
    ).toBeInTheDocument();
  });

  it('offers to clear filters when a filtered search is empty', async () => {
    (getFinanceEntries as jest.Mock).mockResolvedValue({
      data: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: 1,
    });

    render(<FinanceTable searchParams={{ search: 'nada' }} />);

    expect(await screen.findByText('Sin resultados')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Quitar filtros' }),
    ).toHaveAttribute('href', '/records?page=1');
  });

  it('applies search params when provided', async () => {
    const searchParams = {
      search: 'test',
      accion: 'Ingreso',
      from: '2023-01-01',
      to: '2023-01-31',
      tag: ['GSX', 'Viaje'],
      tagMatch: 'any',
      page: '2',
    };

    render(<FinanceTable searchParams={searchParams} />);

    // Wait for the entries to be loaded
    await waitFor(() => {
      expect(getFinanceEntries).toHaveBeenCalled();
    });

    // Check that getFinanceEntries was called with the correct params
    expect(getFinanceEntries).toHaveBeenCalledWith({
      search: 'test',
      accion: 'Ingreso',
      from: '2023-01-01',
      to: '2023-01-31',
      tags: ['GSX', 'Viaje'],
      tagMatch: 'any',
      page: 2,
      itemsPerPage: 100,
      sortBy: 'fecha',
      sortOrder: 'desc',
    });
  });

  it('hides the row, names it in an undo toast, and deletes after the window', async () => {
    jest.useFakeTimers();
    (deleteEntries as jest.Mock).mockImplementation(async () => {
      (getFinanceEntries as jest.Mock).mockResolvedValue({
        ...mockEntries,
        data: [mockEntries.data[1]],
      });
      await Promise.resolve();
    });

    render(<FinanceTable />);

    fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));

    expect(screen.queryByText('Salario')).not.toBeInTheDocument();
    expect(deleteEntries).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Registro eliminado',
        description: expectedDescription,
      }),
    );

    await passUndoWindow();

    expect(deleteEntries).toHaveBeenCalledTimes(1);
    expect(deleteEntries).toHaveBeenCalledWith(['1']);
    expect(screen.queryByText('Salario')).not.toBeInTheDocument();
    expect(screen.getByText('Compra')).toBeInTheDocument();
  });

  it('does not show a deleted row again with an older answer', async () => {
    jest.useFakeTimers();
    (deleteEntries as jest.Mock).mockResolvedValue(undefined);
    render(<FinanceTable />);
    fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));

    let answer: (value: unknown) => void = () => undefined;
    (getFinanceEntries as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    act(() => notifyEntriesChanged());
    (getFinanceEntries as jest.Mock).mockResolvedValue({
      ...mockEntries,
      data: [mockEntries.data[1]],
    });
    await passUndoWindow();
    await act(async () => answer(mockEntries));

    expect(screen.queryByText('Salario')).not.toBeInTheDocument();
    expect(screen.getByText('Compra')).toBeInTheDocument();
  });

  it('brings the row back in place when Deshacer is clicked', async () => {
    jest.useFakeTimers();

    render(<FinanceTable />);

    fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));
    expect(screen.queryByText('Salario')).not.toBeInTheDocument();

    undoLastToast();
    await passUndoWindow();

    expect(screen.getByText('Salario')).toBeInTheDocument();
    expect(deleteEntries).not.toHaveBeenCalled();
  });

  it('keeps a pending row hidden when the table reloads', async () => {
    jest.useFakeTimers();

    render(<FinanceTable />);

    fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));
    expect(screen.queryByText('Salario')).not.toBeInTheDocument();

    // The reload returns entry 1 again; entry 2 is renamed to see it landed.
    (getFinanceEntries as jest.Mock).mockResolvedValueOnce({
      ...mockEntries,
      data: [
        mockEntries.data[0],
        { ...mockEntries.data[1], accion: 'Compra recargada' },
      ],
    });
    fireEvent.click(screen.getByLabelText('Ordenar por cantidad'));

    expect(await screen.findByText('Compra recargada')).toBeInTheDocument();
    expect(screen.queryByText('Salario')).not.toBeInTheDocument();
  });

  describe('when a record is added in the quick-add window', () => {
    const withCafe = {
      ...mockEntries,
      data: [
        { ...mockEntries.data[1], id: '3', que: 'Café' },
        ...mockEntries.data,
      ],
      totalItems: 3,
    };

    it('shows it at once', async () => {
      render(<FinanceTable />);
      await screen.findByRole('button', { name: 'Trabajo' });

      (getFinanceEntries as jest.Mock).mockResolvedValue(withCafe);
      act(() => notifyEntriesChanged());

      expect(
        await screen.findByRole('button', { name: 'Café' }),
      ).toBeInTheDocument();
      expect(getFinanceEntries).toHaveBeenCalledTimes(2);
    });

    it('keeps a row hidden that is waiting to be deleted', async () => {
      jest.useFakeTimers();
      render(<FinanceTable />);
      fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));

      (getFinanceEntries as jest.Mock).mockResolvedValue(withCafe);
      act(() => notifyEntriesChanged());

      expect(
        await screen.findByRole('button', { name: 'Café' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Trabajo' }),
      ).not.toBeInTheDocument();
    });

    it('ignores the answer of the reload once the page has changed', async () => {
      const { rerender } = render(<FinanceTable />);
      await screen.findByRole('button', { name: 'Trabajo' });

      let answerReload: (value: unknown) => void = () => undefined;
      (getFinanceEntries as jest.Mock).mockReturnValueOnce(
        new Promise((resolve) => {
          answerReload = resolve;
        }),
      );
      act(() => notifyEntriesChanged());

      (getFinanceEntries as jest.Mock).mockResolvedValue({
        ...mockEntries,
        data: [{ ...mockEntries.data[1], id: '9', que: 'Alquiler' }],
      });
      rerender(<FinanceTable searchParams={{ page: '2' }} />);
      await screen.findByRole('button', { name: 'Alquiler' });

      await act(async () => answerReload(withCafe));

      expect(
        screen.queryByRole('button', { name: 'Café' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Alquiler' }),
      ).toBeInTheDocument();
    });

    it('keeps the rows when they cannot load again', async () => {
      render(<FinanceTable />);
      await screen.findByRole('button', { name: 'Trabajo' });

      (getFinanceEntries as jest.Mock).mockResolvedValue({
        data: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        failed: true,
      });
      await act(async () => notifyEntriesChanged());

      expect(getFinanceEntries).toHaveBeenCalledTimes(2);
      expect(
        screen.getByRole('button', { name: 'Trabajo' }),
      ).toBeInTheDocument();
    });
  });

  it('copies and deletes while the app still asks who is signed in', async () => {
    jest.useFakeTimers();
    mockSession = { status: 'loading' };
    (deleteEntries as jest.Mock).mockResolvedValue(undefined);
    render(<FinanceTable />);

    fireEvent.click(await screen.findByLabelText('Duplicar entrada 1'));
    expect(duplicateEntry).toHaveBeenCalledWith('1');

    fireEvent.click(screen.getByLabelText('Eliminar entrada 2'));
    await passUndoWindow();
    expect(deleteEntries).toHaveBeenCalledWith(['2']);
  });

  it('asks to sign in when nobody is signed in', async () => {
    mockSession = { status: 'unauthenticated', data: null };
    render(<FinanceTable />);
    fireEvent.click(await screen.findByLabelText('Duplicar entrada 1'));
    expect(duplicateEntry).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Debes iniciar sesión para duplicar entradas',
      }),
    );
  });

  it('sends no delete when nobody is signed in', async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockSession = { status: 'unauthenticated', data: null };
    render(<FinanceTable />);
    fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));
    await passUndoWindow();

    expect(deleteEntries).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenLastCalledWith({
      title: 'Error al eliminar la entrada',
      variant: 'destructive',
    });
    expect(screen.getByText('Salario')).toBeInTheDocument();
  });

  it('stays on the page asked for when a copy is stored late', async () => {
    let store: () => void = () => undefined;
    (duplicateEntry as jest.Mock).mockReturnValue(
      new Promise<void>((resolve) => {
        store = resolve;
      }),
    );
    (getFinanceEntries as jest.Mock).mockImplementation(
      async ({ page }: { page: number }) =>
        await Promise.resolve(
          page === 2
            ? {
                ...mockEntries,
                data: [{ ...mockEntries.data[1], id: '9', que: 'Alquiler' }],
              }
            : mockEntries,
        ),
    );
    const { rerender } = render(<FinanceTable />);
    fireEvent.click(await screen.findByLabelText('Duplicar entrada 1'));
    rerender(<FinanceTable searchParams={{ page: '2' }} />);
    await screen.findByRole('button', { name: 'Alquiler' });

    await act(async () => store());

    expect(
      screen.getByRole('button', { name: 'Alquiler' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Trabajo' }),
    ).not.toBeInTheDocument();
    expect(getFinanceEntries).toHaveBeenCalledTimes(3);
  });

  describe('while a copy is saved', () => {
    let store: () => void;
    const button = (name: string) => screen.getByRole('button', { name });

    beforeEach(() => {
      (duplicateEntry as jest.Mock).mockReturnValue(
        new Promise<void>((resolve) => {
          store = resolve;
        }),
      );
    });

    it('turns off only the buttons of that record', async () => {
      render(<FinanceTable />);
      fireEvent.click(await screen.findByLabelText('Duplicar entrada 1'));

      expect(button('Duplicar entrada 1')).toBeDisabled();
      expect(button('Eliminar entrada 1')).toBeDisabled();
      expect(button('Duplicar entrada 2')).toBeEnabled();
      expect(button('Eliminar entrada 2')).toBeEnabled();

      await act(async () => store());
      expect(button('Duplicar entrada 1')).toBeEnabled();
    });

    it.each([
      ['closes its window', 'Trabajo', 0],
      ['leaves the window of another record open', 'Supermercado', 1],
    ])('%s once it is stored', async (_name, que, windowsLeft) => {
      render(<FinanceTable />);
      fireEvent.click(await screen.findByLabelText('Duplicar entrada 1'));
      fireEvent.click(button(que));
      const inWindow = within(screen.getByRole('dialog', { name: que }));
      const copy = inWindow.getByRole<HTMLButtonElement>('button', {
        name: /^Duplicar/,
      });
      expect(copy.disabled).toBe(windowsLeft === 0);

      await act(async () => store());
      expect(screen.queryAllByRole('dialog')).toHaveLength(windowsLeft);
    });
  });

  describe('when another page is asked for', () => {
    const pageOne = { ...mockEntries, totalPages: 2 };
    const pageTwo = {
      ...pageOne,
      data: [{ ...mockEntries.data[1], id: '9', que: 'Alquiler' }],
      currentPage: 2,
    };
    const button = (name: string) => screen.getByRole('button', { name });

    it('gives no key to the old rows, only to the page buttons', async () => {
      (getFinanceEntries as jest.Mock).mockResolvedValue(pageOne);
      const { rerender } = render(<FinanceTable />);
      await screen.findByRole('button', { name: 'Trabajo' });
      expect(takesKeys(button('Trabajo'))).toBe(true);

      let answer: (value: unknown) => void = () => undefined;
      (getFinanceEntries as jest.Mock).mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      rerender(<FinanceTable searchParams={{ page: '2' }} />);
      expect(takesKeys(button('Trabajo'))).toBe(false);
      expect(takesKeys(button('Página anterior'))).toBe(true);

      await act(async () => answer(pageTwo));
      expect(takesKeys(button('Alquiler'))).toBe(true);
    });

    it.each([
      ['Editar entrada 1', '/edit/1'],
      ['Página siguiente', `/records?page=2&itemsPerPage=${ITEMS_PER_PAGE}`],
      ['Ordenar por fecha', '/records?sortBy=fecha&sortOrder=asc'],
    ])('marks the page after %s until it is there', async (name, href) => {
      (getFinanceEntries as jest.Mock).mockResolvedValue(pageOne);
      render(<FinanceTable />);
      await screen.findByRole('button', { name: 'Trabajo' });

      fireEvent.click(screen.getByLabelText(name));
      expect(mockGoTo.mock.calls).toEqual([[href]]);
    });

    it('keeps the way back when the last page loses its last row', async () => {
      jest.useFakeTimers();
      (deleteEntries as jest.Mock).mockResolvedValue(undefined);
      (getFinanceEntries as jest.Mock).mockResolvedValue({
        ...pageTwo,
        totalItems: 101,
      });
      render(<FinanceTable searchParams={{ page: '2' }} />);
      fireEvent.click(await screen.findByLabelText('Eliminar entrada 9'));
      expect(button('Página anterior')).toBeEnabled();

      (getFinanceEntries as jest.Mock).mockResolvedValue({
        ...pageTwo,
        data: [],
        totalItems: 100,
        totalPages: 1,
      });
      await passUndoWindow();
      expect(getFinanceEntries).toHaveBeenCalledTimes(2);
      expect(button('Página anterior')).toBeEnabled();
      expect(screen.getByText('Página 2 de 2')).toBeInTheDocument();
    });

    it('takes the search along to the edit page, to come back to it', async () => {
      window.history.pushState(null, '', '/records?search=caf%C3%A9&page=2');
      (getFinanceEntries as jest.Mock).mockResolvedValue(pageOne);
      render(<FinanceTable />);

      fireEvent.click(await screen.findByLabelText('Editar entrada 1'));
      expect(mockGoTo.mock.calls).toEqual([
        [`/edit/1?volver=${encodeURIComponent('?search=caf%C3%A9&page=2')}`],
      ]);
      window.history.pushState(null, '', '/');
    });
  });

  it('opens the detail sheet from the keyboard-reachable description', async () => {
    render(<FinanceTable />);

    const open = await screen.findByRole('button', { name: 'Trabajo' });
    expect(open.tagName).toBe('BUTTON');
    fireEvent.click(open);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it.each(['Guardar', 'Esc'])(
    'is back on the row after the form (%s)',
    async (way) => {
      const originalFetch = global.fetch;
      global.fetch = jest.fn(
        async (_url: string, init?: RequestInit) =>
          ({
            ok: true,
            status: 200,
            json: async () => (init ? { id: 'r1' } : []),
          }) as Response,
      ) as typeof fetch;
      try {
        render(<FinanceTable />);
        const row = await screen.findByRole('button', { name: 'Supermercado' });
        row.focus();
        fireEvent.click(row);
        fireEvent.click(
          await screen.findByRole('button', { name: 'Se repite' }),
        );

        const form = await screen.findByRole('dialog', {
          name: 'Nuevo recurrente',
        });
        expect(screen.getAllByRole('dialog')).toEqual([form]);
        expect(within(form).getByLabelText('Nombre')).toHaveValue(
          'Supermercado',
        );

        if (way === 'Guardar') {
          fireEvent.click(
            within(form).getByRole('button', { name: /Añadir registro/ }),
          );
        } else {
          fireEvent.keyDown(form, { key: 'Escape' });
        }
        await waitFor(() =>
          expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
        await waitFor(() => expect(row).toHaveFocus());
        expect(getFinanceEntries).toHaveBeenCalledTimes(
          way === 'Guardar' ? 2 : 1,
        );
      } finally {
        global.fetch = originalFetch;
      }
    },
  );

  it('restores the row and reports it when the server delete fails', async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    (deleteEntries as jest.Mock).mockRejectedValue(new Error('db down'));

    render(<FinanceTable />);

    fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));
    await passUndoWindow();

    expect(mockToast).toHaveBeenCalledWith({
      title: 'Error al eliminar la entrada',
      variant: 'destructive',
    });
    expect(await screen.findByText('Salario')).toBeInTheDocument();
  });

  async function openBulkDelete() {
    await screen.findByText('Salario');
    fireEvent.click(screen.getByLabelText('Seleccionar todas las filas'));
    fireEvent.click(
      await screen.findByLabelText('Eliminar entradas seleccionadas'),
    );
    return await screen.findByRole('dialog');
  }

  it('asks before deleting the selected rows and cancels safely', async () => {
    render(<FinanceTable />);

    const dialog = await openBulkDelete();

    expect(
      within(dialog).getByText('¿Eliminar 2 registros?'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Cancelar' }),
    ).toHaveFocus();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Salario')).toBeInTheDocument();
    expect(deleteEntries).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('gives the focus back when the question about the selected rows closes', async () => {
    render(<FinanceTable />);
    await screen.findByText('Salario');
    fireEvent.click(screen.getByLabelText('Seleccionar todas las filas'));
    const opener = screen.getByLabelText('Eliminar entradas seleccionadas');
    opener.focus();
    fireEvent.click(opener);

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('deletes the selected rows after confirming, with one undo for all', async () => {
    jest.useFakeTimers();
    (deleteEntries as jest.Mock).mockResolvedValue(undefined);

    render(<FinanceTable />);

    const dialog = await openBulkDelete();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));

    expect(screen.queryByText('Salario')).not.toBeInTheDocument();
    expect(screen.queryByText('Compra')).not.toBeInTheDocument();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: '2 registros eliminados' }),
    );
    expect(deleteEntries).not.toHaveBeenCalled();

    await passUndoWindow();

    expect(deleteEntries).toHaveBeenCalledTimes(1);
    expect(deleteEntries).toHaveBeenCalledWith(['1', '2']);
  });

  it('brings the rows back and reports it when a bulk delete fails', async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    (deleteEntries as jest.Mock).mockRejectedValue(new Error('db down'));

    render(<FinanceTable />);

    const dialog = await openBulkDelete();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    await passUndoWindow();

    expect(mockToast).toHaveBeenCalledWith({
      title: 'Error al eliminar las entradas',
      variant: 'destructive',
    });
    expect(await screen.findByText('Salario')).toBeInTheDocument();
    expect(screen.getByText('Compra')).toBeInTheDocument();
  });

  it('does not select a row that is waiting to be deleted', async () => {
    jest.useFakeTimers();

    render(<FinanceTable />);

    fireEvent.click(await screen.findByLabelText('Eliminar entrada 1'));
    fireEvent.click(screen.getByLabelText('Seleccionar todas las filas'));

    expect(screen.getByText('1 seleccionados')).toBeInTheDocument();
  });

  describe('marks for the keyboard', () => {
    it('marks each row', async () => {
      render(<FinanceTable />);

      for (const name of ['Trabajo', 'Supermercado']) {
        const open = await screen.findByRole('button', { name });
        expect(open.closest('tr')).toHaveAttribute('data-shortcut-row');
      }
      expect(document.querySelectorAll('[data-shortcut-row]')).toHaveLength(2);
    });

    it.each([
      ['edit', 'Editar entrada 1'],
      ['duplicate', 'Duplicar entrada 1'],
      ['delete', 'Eliminar entrada 1'],
    ])('marks the button that does "%s" in a row', async (mark, name) => {
      render(<FinanceTable />);

      const button = await screen.findByRole('button', { name });
      expect(button).toHaveAttribute('data-shortcut', mark);
      expect(
        button.closest('tr')?.querySelectorAll(`[data-shortcut="${mark}"]`),
      ).toHaveLength(1);
    });

    it('marks the buttons for the previous and the next page', async () => {
      (getFinanceEntries as jest.Mock).mockResolvedValue({
        ...mockEntries,
        totalPages: 3,
      });
      render(<FinanceTable searchParams={{ page: '2' }} />);

      expect(
        await screen.findByRole('button', { name: 'Página anterior' }),
      ).toHaveAttribute('data-shortcut', 'page-prev');
      expect(
        screen.getByRole('button', { name: 'Página siguiente' }),
      ).toHaveAttribute('data-shortcut', 'page-next');
    });
  });

  describe('on mobile', () => {
    const originalMatchMedia = window.matchMedia;

    beforeEach(() => {
      window.matchMedia = jest.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      }));
    });

    afterEach(() => {
      window.matchMedia = originalMatchMedia;
    });

    it('renders a list of records instead of the table', async () => {
      render(<FinanceTable />);

      const items = await screen.findAllByRole('listitem');
      expect(items).toHaveLength(2);
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.getByText('Trabajo')).toBeInTheDocument();
    });

    it.each([
      ['by day', undefined],
      ['in one list', { sortBy: 'cantidad' }],
    ])('marks each row for the keyboard, %s', async (_name, searchParams) => {
      render(<FinanceTable searchParams={searchParams} />);
      const rows = await screen.findAllByRole('listitem');

      for (const row of rows) {
        expect(row).toHaveAttribute('data-shortcut-row');
        expect(takesKeys(row)).toBe(true);
      }
    });

    it('gives no key to the old rows while another page loads', async () => {
      const { rerender } = render(<FinanceTable />);
      const [row] = await screen.findAllByRole('listitem');

      (getFinanceEntries as jest.Mock).mockReturnValueOnce(
        new Promise(() => {}),
      );
      rerender(<FinanceTable searchParams={{ page: '2' }} />);
      expect(row).toBeInTheDocument();
      expect(takesKeys(row)).toBe(false);
    });

    it('opens the detail sheet and deletes only after confirming', async () => {
      jest.useFakeTimers();
      (deleteEntries as jest.Mock).mockResolvedValue(undefined);
      render(<FinanceTable />);

      fireEvent.click(await screen.findByRole('button', { name: /Trabajo/ }));
      expect(await screen.findByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Nota', { selector: 'dt' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
      expect(deleteEntries).not.toHaveBeenCalled();

      fireEvent.click(
        screen.getByRole('button', { name: 'Eliminar entrada 1' }),
      );
      expect(deleteEntries).not.toHaveBeenCalled();
      await passUndoWindow();
      expect(deleteEntries).toHaveBeenCalledTimes(1);
    });
  });
});
