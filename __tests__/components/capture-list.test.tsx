import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import {
  CaptureList,
  type CaptureRow,
} from '@/components/captures/capture-list';
import { refreshPendingCaptures } from '@/hooks/use-pending-captures';
import { confirmCapture, deleteEntry } from '@/lib/actions';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}));
jest.mock('@/components/shortcuts/page-change', () => ({
  GoLink: ({ children, ...props }: React.ComponentProps<'a'>) => (
    <a {...props} data-go-link>
      {children}
    </a>
  ),
}));
jest.mock('@/lib/actions', () => ({
  confirmCapture: jest.fn(),
  deleteEntry: jest.fn(),
}));
jest.mock('@/hooks/use-pending-captures', () => ({
  refreshPendingCaptures: jest.fn(),
}));

const confirmMock = confirmCapture as jest.MockedFunction<
  typeof confirmCapture
>;
const deleteMock = deleteEntry as jest.MockedFunction<typeof deleteEntry>;

const PENDING: CaptureRow = {
  id: 'e-1',
  fecha: '2026-12-06T13:32:00.000Z',
  tipo: 'Transporte público',
  accion: 'Gasto',
  comercio: 'Uber',
  que: 'Taxi',
  plataforma_pago: 'Revolut',
  cantidad: 12,
  reasons: ['Lectura poco segura'],
  original: null,
  notas: ['Importe original: 13,00 USD'],
  desde: 'Desde una captura',
};

const RECENT: CaptureRow = {
  ...PENDING,
  id: 'e-2',
  comercio: 'Mercadona',
  que: 'Supermercado',
  tipo: 'Comida',
  cantidad: 43.2,
  reasons: [],
  notas: [],
};

/** A USD payment with no euros on screen, saved at 0 €. */
const UNCONVERTED: CaptureRow = {
  ...PENDING,
  id: 'e-3',
  comercio: 'Starbucks',
  que: 'Café',
  cantidad: 0,
  reasons: ['Falta el importe en euros'],
  original: '1.500,00 JPY',
  notas: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  confirmMock.mockResolvedValue(true);
  deleteMock.mockResolvedValue(undefined);
});

describe('CaptureList', () => {
  it('lists pending captures first, with why they need a look', () => {
    render(<CaptureList pending={[PENDING]} recent={[RECENT]} />);
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings).toEqual(['Por revisar', 'Recientes']);
    expect(screen.getByText('Importe original: 13,00 USD')).toBeInTheDocument();
    expect(screen.queryByText(/Confianza/)).toBeNull();
  });

  it('heads a row with the shop and shows how it is filed below', () => {
    render(<CaptureList pending={[RECENT]} recent={[]} />);
    expect(screen.getByText('Mercadona')).toBeInTheDocument();
    expect(
      screen.getByText('Comida · Supermercado · Revolut'),
    ).toBeInTheDocument();
  });

  it('leaves Qué out when it only repeats the shop', () => {
    render(<CaptureList pending={[{ ...RECENT, que: null }]} recent={[]} />);
    expect(screen.getByText('Comida · Revolut')).toBeInTheDocument();
  });

  it('shows each stored review reason on its row', () => {
    render(<CaptureList pending={[PENDING]} recent={[RECENT]} />);
    render(<CaptureList pending={[UNCONVERTED]} recent={[]} />);
    expect(screen.getByText('Lectura poco segura')).toBeInTheDocument();
    expect(screen.getByText('Falta el importe en euros')).toBeInTheDocument();
  });

  it('heads an unconverted capture with its real amount and currency', () => {
    render(<CaptureList pending={[UNCONVERTED]} recent={[]} />);
    expect(screen.getByText('1.500,00 JPY')).toBeInTheDocument();
    expect(screen.queryByText(/€/)).toBeNull();
  });

  it('shows where each row came from, also when it is finished', () => {
    render(
      <CaptureList
        pending={[PENDING]}
        recent={[{ ...RECENT, desde: 'Desde un agente' }]}
      />,
    );
    expect(screen.getByText('Desde una captura')).toBeInTheDocument();
    expect(screen.getByText('Desde un agente')).toBeInTheDocument();
  });

  it('says that nothing waits', () => {
    render(<CaptureList pending={[]} recent={[RECENT]} />);
    expect(
      screen.getByText('Nada pendiente. Todo está revisado.'),
    ).toBeInTheDocument();
  });

  it('refuses to confirm a capture without euros and says why', () => {
    render(<CaptureList pending={[UNCONVERTED]} recent={[]} />);
    const confirm = screen.getByLabelText('Confirmar Starbucks');
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAccessibleDescription(
      /Se guardó sin importe en euros. Añádelo con Editar: al guardarlo, queda confirmado\./,
    );
    fireEvent.click(confirm);
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it('explains when the server refuses a confirmation', async () => {
    confirmMock.mockResolvedValue(false);
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se ha podido confirmar',
    );
  });

  it('adds no chip to a pending capture with nothing to check', () => {
    render(<CaptureList pending={[RECENT]} recent={[]} />);
    expect(screen.queryByText('Por revisar', { selector: 'span' })).toBeNull();
    expect(screen.getByLabelText('Confirmar Mercadona')).toBeEnabled();
  });

  it('offers confirm only on pending captures', () => {
    render(<CaptureList pending={[PENDING]} recent={[RECENT]} />);
    expect(screen.getByLabelText('Confirmar Uber')).toBeInTheDocument();
    expect(screen.queryByLabelText('Confirmar Mercadona')).toBeNull();
  });

  it('confirms in one tap and refreshes the list and the badge', async () => {
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    await waitFor(() => expect(confirmMock).toHaveBeenCalledWith('e-1'));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(refreshPendingCaptures).toHaveBeenCalled();
  });

  it('keeps a row saving while another row finishes first', async () => {
    const answers = new Map<string, (ok: boolean) => void>();
    confirmMock.mockImplementation(
      async (id: string) =>
        await new Promise<boolean>((resolve) => {
          answers.set(id, resolve);
        }),
    );
    const SECOND: CaptureRow = {
      ...PENDING,
      id: 'e-4',
      comercio: 'Taxi',
    };
    render(<CaptureList pending={[PENDING, SECOND]} recent={[]} />);

    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    fireEvent.click(screen.getByLabelText('Confirmar Taxi'));
    await waitFor(() => expect(answers.size).toBe(2));

    answers.get('e-1')?.(true);
    await waitFor(() =>
      expect(screen.getByLabelText('Confirmar Uber')).toBeEnabled(),
    );
    const taxi = screen.getByLabelText('Confirmar Taxi');
    expect(taxi).toBeDisabled();
    expect(taxi).toHaveTextContent('Guardando');
    expect(screen.getByLabelText('Eliminar Taxi')).toBeDisabled();

    answers.get('e-4')?.(true);
    await waitFor(() => expect(taxi).toBeEnabled());
  });

  it('keeps a delete question open when another row finishes', async () => {
    let answer: (ok: boolean) => void = () => undefined;
    confirmMock.mockImplementation(
      async () =>
        await new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    render(<CaptureList pending={[PENDING]} recent={[RECENT]} />);

    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    fireEvent.click(screen.getByLabelText('Eliminar Mercadona'));
    answer(true);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(
      screen.getByRole('alertdialog', { name: '¿Eliminar Mercadona?' }),
    ).toBeInTheDocument();
  });

  it('links edit to the existing edit flow and back here', () => {
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    const edit = screen.getByLabelText('Editar Uber');
    expect(edit).toHaveAttribute('href', '/edit/e-1?volver=capturas');
    expect(edit).toHaveAttribute('data-go-link');
  });

  it('asks once before deleting', async () => {
    render(<CaptureList pending={[]} recent={[RECENT]} />);
    fireEvent.click(screen.getByLabelText('Eliminar Mercadona'));
    expect(deleteMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalled());
    const form = deleteMock.mock.calls[0]?.[0];
    expect(form.get('entryId')).toBe('e-2');
  });

  it('shows an error when the change could not be saved', async () => {
    confirmMock.mockRejectedValue(new Error('offline'));
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se ha podido guardar',
    );
  });

  it('marks the rows of both lists', () => {
    render(<CaptureList pending={[PENDING]} recent={[RECENT]} />);
    for (const row of screen.getAllByRole('listitem')) {
      expect(row).toHaveAttribute('data-shortcut-row');
    }
  });

  it('keeps a confirmed row busy until the new lists arrive', async () => {
    const { rerender } = render(
      <CaptureList pending={[PENDING]} recent={[]} />,
    );
    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByLabelText('Confirmar Uber')).toBeEnabled(),
    );
    expect(screen.getByRole('listitem')).toHaveAttribute('aria-busy', 'true');

    rerender(<CaptureList pending={[]} recent={[{ ...PENDING }]} />);
    expect(screen.getByRole('listitem')).not.toHaveAttribute('aria-busy');
  });

  it('keeps a row busy when it is saved after the lists changed', async () => {
    let answer: (ok: boolean) => void = () => undefined;
    confirmMock.mockImplementation(
      async () =>
        await new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    const { rerender } = render(
      <CaptureList pending={[PENDING]} recent={[]} />,
    );
    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    rerender(<CaptureList pending={[{ ...PENDING }]} recent={[]} />);
    answer(true);
    await waitFor(() =>
      expect(screen.getByLabelText('Confirmar Uber')).toBeEnabled(),
    );
    expect(screen.getByRole('listitem')).toHaveAttribute('aria-busy', 'true');
  });

  it('frees a row at once when saving it failed', async () => {
    confirmMock.mockRejectedValue(new Error('offline'));
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    fireEvent.click(screen.getByLabelText('Confirmar Uber'));
    await screen.findByRole('alert');
    await waitFor(() =>
      expect(screen.getByRole('listitem')).not.toHaveAttribute('aria-busy'),
    );
  });

  it('marks edit and delete, but not the answer to the question', () => {
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    expect(screen.getByRole('link', { name: 'Editar Uber' })).toHaveAttribute(
      'data-shortcut',
      'edit',
    );
    const ask = screen.getByLabelText('Eliminar Uber');
    expect(ask).toHaveAttribute('data-shortcut', 'delete');

    fireEvent.click(ask);
    const answer = screen.getByRole('button', { name: 'Eliminar' });
    expect(answer).not.toHaveAttribute('data-shortcut');
    expect(answer).toHaveAttribute('tabindex', '0');
  });

  it('starts the question on Cancelar and returns to the button that asked', () => {
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    fireEvent.click(screen.getByLabelText('Eliminar Uber'));
    const cancel = screen.getByRole('button', { name: 'Cancelar' });
    expect(cancel).toHaveFocus();
    expect(cancel).toHaveAttribute('tabindex', '0');

    fireEvent.click(cancel);
    expect(screen.getByLabelText('Eliminar Uber')).toHaveFocus();
  });

  it('points to the Shortcut setup when there are no captures', () => {
    render(<CaptureList pending={[]} recent={[]} />);
    expect(screen.getByText('Aún no hay capturas')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Configurar el atajo' }),
    ).toHaveAttribute('href', '/user#capturas');
  });
});
