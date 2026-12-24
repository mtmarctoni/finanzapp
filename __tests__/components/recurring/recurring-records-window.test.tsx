import { act, fireEvent, render, screen } from '@testing-library/react';

import RecurringRecords from '@/components/recurring-records';
import type { RecurringRecord } from '@/types/finance';

const mockToast = jest.fn();
const mockAddRecord = jest.fn();
const mockRecords = [
  {
    id: 'r1',
    name: 'Gimnasio',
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
  },
] as unknown as RecurringRecord[];

jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));
jest.mock('@/components/recurring/use-is-wide', () => ({
  useIsWide: () => false,
}));
jest.mock('@/components/recurring/use-recurring-records', () => ({
  useRecurringRecords: () => ({
    recurringRecords: mockRecords,
    loading: false,
    addRecord: mockAddRecord,
    updateRecord: jest.fn(),
    deleteRecord: jest.fn(),
    generateRecords: jest.fn(),
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ tipo: ['Ocio'], tags: [] }),
  });
});

/** Opens a window, and waits for what the page and the form load by themselves. */
async function openWith(button: string) {
  await act(async () => {
    render(<RecurringRecords />);
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: button }));
  });
}

it('starts the form in Nombre', async () => {
  await openWith('Nuevo');

  expect(screen.getByLabelText('Nombre')).toHaveFocus();
});

it('says what is missing and moves the cursor there', async () => {
  await openWith('Nuevo');
  fireEvent.change(screen.getByLabelText('Nombre'), {
    target: { value: 'Alquiler' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Añadir registro' }));

  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Datos incompletos' }),
  );
  expect(mockAddRecord).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Importe')).toHaveFocus();
});

it('puts the focus on the detail window, which has no form', async () => {
  await openWith('Ver Gimnasio');

  expect(screen.getByRole('dialog')).toHaveFocus();
});
