import { act, fireEvent, render, screen } from '@testing-library/react';

import RecurringRecords from '@/components/recurring-records';
import type { RecurringRecord } from '@/types/finance';

jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: jest.fn() }),
}));
let mockWide = false;
jest.mock('@/components/recurring/use-is-wide', () => ({
  useIsWide: () => mockWide,
}));

function record(overrides: Partial<RecurringRecord>): RecurringRecord {
  return {
    id: 'r',
    name: 'Registro',
    accion: 'Gasto',
    tipo: 'Ocio',
    detalle1: '',
    detalle2: '',
    quien: 'Yo',
    amount: 10,
    frequency: 'monthly',
    active: true,
    dia: 1,
    plataforma_pago: 'Tarjeta',
    tags: [],
    cuenta_pagos: false,
    plan_total: null,
    ...overrides,
  } as RecurringRecord;
}

const mockRecords: RecurringRecord[] = [
  record({ id: 'r1', name: 'Café Central', tags: ['Suscripción'] }),
  record({ id: 'r2', name: 'Gimnasio' }),
];

jest.mock('@/components/recurring/use-recurring-records', () => ({
  useRecurringRecords: () => ({
    recurringRecords: mockRecords,
    loading: false,
    addRecord: jest.fn(),
    updateRecord: jest.fn(),
    deleteRecord: jest.fn(),
    generateRecords: jest.fn(),
  }),
}));

function searchFor(text: string) {
  fireEvent.change(screen.getByLabelText('Buscar recurrentes'), {
    target: { value: text },
  });
}

function shown(name: string) {
  return screen.queryByRole('button', { name: `Ver ${name}` }) !== null;
}

beforeEach(() => {
  mockWide = false;
});

describe('recurring records search', () => {
  it('marks the search field for the keyboard', () => {
    render(<RecurringRecords />);

    expect(screen.getByLabelText('Buscar recurrentes')).toHaveAttribute(
      'data-shortcut',
      'search',
    );
  });

  it('ignores accents and case', () => {
    render(<RecurringRecords />);
    searchFor('cafe');

    expect(shown('Café Central')).toBe(true);
    expect(shown('Gimnasio')).toBe(false);
  });

  it('searches the tag text', () => {
    render(<RecurringRecords />);
    searchFor('suscripcion');

    expect(shown('Café Central')).toBe(true);
    expect(shown('Gimnasio')).toBe(false);
  });

  it('needs every word', () => {
    render(<RecurringRecords />);
    searchFor('gimnasio cafe');

    expect(shown('Café Central')).toBe(false);
    expect(shown('Gimnasio')).toBe(false);
  });
});

describe('recurring records rows', () => {
  async function focusGimnasio() {
    const { rerender } = await act(async () => render(<RecurringRecords />));
    const row = screen.getByRole('button', { name: 'Ver Gimnasio' });
    act(() => row.focus());
    return { row, rerender };
  }

  it('marks each row for the keyboard', async () => {
    const { row } = await focusGimnasio();

    expect(row.closest('li')).toHaveAttribute('data-shortcut-row');
  });

  it('shows the record of the focused row in the panel', async () => {
    mockWide = true;
    await focusGimnasio();

    expect(screen.getByRole('heading', { name: 'Gimnasio' })).toBeVisible();
  });

  it('still shows it when only then the window gets wide enough for the panel', async () => {
    const { rerender } = await focusGimnasio();
    mockWide = true;
    rerender(<RecurringRecords />);

    expect(screen.getByRole('heading', { name: 'Gimnasio' })).toBeVisible();
  });

  it('opens nothing on focus when there is no panel', async () => {
    await focusGimnasio();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Gimnasio' })).toBeNull();
  });

  it.each([
    ['the panel', true],
    ['the window of a narrow screen', false],
  ])('marks Editar and Eliminar in %s', async (_place, wide) => {
    mockWide = wide;
    const { row } = await focusGimnasio();
    fireEvent.click(row);

    expect(screen.getByRole('button', { name: 'Editar' })).toHaveAttribute(
      'data-shortcut',
      'edit',
    );
    expect(screen.getByRole('button', { name: 'Eliminar' })).toHaveAttribute(
      'data-shortcut',
      'delete',
    );
  });
});
