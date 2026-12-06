import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import {
  CaptureList,
  type CaptureRow,
} from '@/components/captures/capture-list';
import { refreshPendingCaptures } from '@/hooks/use-pending-captures';
import { confirmCapture, deleteEntry } from '@/lib/actions';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push: jest.fn() }),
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
  que: 'Uber',
  plataforma_pago: 'Revolut',
  cantidad: 12,
  detalle1: null,
  detalle2: 'Sin convertir: 12,00 USD',
  confianza: 0.55,
  reasons: ['Lectura poco segura', 'Importe en otra moneda'],
};

const RECENT: CaptureRow = {
  ...PENDING,
  id: 'e-2',
  que: 'Mercadona',
  tipo: 'Supermercado',
  cantidad: 43.2,
  detalle2: null,
  confianza: 0.95,
  reasons: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  confirmMock.mockResolvedValue(undefined);
  deleteMock.mockResolvedValue(undefined);
});

describe('CaptureList', () => {
  it('lists pending captures first, with why they need a look', () => {
    render(<CaptureList pending={[PENDING]} recent={[RECENT]} />);
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings).toEqual(['Por revisar', 'Recientes']);
    expect(screen.getByText('Sin convertir: 12,00 USD')).toBeInTheDocument();
    expect(screen.getByText('Confianza 55%')).toBeInTheDocument();
  });

  it('shows each stored review reason on its row', () => {
    render(<CaptureList pending={[PENDING]} recent={[RECENT]} />);
    expect(screen.getByText('Lectura poco segura')).toBeInTheDocument();
    expect(screen.getByText('Importe en otra moneda')).toBeInTheDocument();
  });

  it('marks a pending capture without stored reasons as pending', () => {
    render(<CaptureList pending={[{ ...PENDING, reasons: [] }]} recent={[]} />);
    expect(
      screen.getByText('Por revisar', { selector: 'span' }),
    ).toBeInTheDocument();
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

  it('links edit to the existing edit flow and back here', () => {
    render(<CaptureList pending={[PENDING]} recent={[]} />);
    expect(screen.getByLabelText('Editar Uber')).toHaveAttribute(
      'href',
      '/edit/e-1?volver=capturas',
    );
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

  it('points to the Shortcut setup when there are no captures', () => {
    render(<CaptureList pending={[]} recent={[]} />);
    expect(screen.getByText('Aún no hay capturas')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Configurar el atajo' }),
    ).toHaveAttribute('href', '/user#capturas');
  });
});
