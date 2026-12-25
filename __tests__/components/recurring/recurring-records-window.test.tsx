import { act, fireEvent, render, screen } from '@testing-library/react';

import RecurringRecords from '@/components/recurring-records';
import { isTyping } from '@/components/shortcuts/targets';
import type { RecurringRecord } from '@/types/finance';

const mockToast = jest.fn();
const mockAddRecord = jest.fn();
const mockUpdateRecord = jest.fn();
const mockGenerateRecords = jest.fn();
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
  {
    id: 'r2',
    name: 'Netflix',
    accion: 'Gasto',
    tipo: 'Ocio',
    detalle1: '',
    detalle2: '',
    quien: 'Yo',
    amount: '12.345', // Postgres answers with a text.
    frequency: 'monthly',
    active: true,
    dia: 1,
    plataforma_pago: 'Tarjeta',
    tags: [],
    cuenta_pagos: true,
    plan_total: '1299.50',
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
    updateRecord: mockUpdateRecord,
    deleteRecord: jest.fn(),
    generateRecords: mockGenerateRecords,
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

describe('the amounts of a stored record', () => {
  const UNREADABLE = 'Número no válido. Escríbelo así: 1.234,56';
  const amount = () => screen.getByLabelText('Importe');
  const total = () => screen.getByLabelText('Total del plan');
  const type = (field: HTMLElement, value: string) =>
    fireEvent.change(field, { target: { value } });
  const press = async (name: string) =>
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name }));
    });

  beforeEach(async () => {
    await openWith('Ver Netflix');
    await press('Editar');
  });

  it('keep their three decimals when nobody changes them', async () => {
    expect(amount()).toHaveValue('12,345');
    expect(total()).toHaveValue('1299,5');
    await press('Guardar cambios');

    expect(mockUpdateRecord).toHaveBeenCalledWith(
      'r2',
      expect.objectContaining({ amount: 12.345, plan_total: 1299.5 }),
    );
  });

  it('are not saved when Importe cannot be read', async () => {
    type(amount(), '1.34,56');
    expect(screen.queryByText(UNREADABLE)).not.toBeInTheDocument();
    await press('Guardar cambios');

    expect(amount()).toHaveValue('1.34,56');
    expect(amount()).toHaveFocus();
    expect(amount()).toHaveAccessibleDescription(UNREADABLE);
    expect(mockUpdateRecord).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();

    type(amount(), '1.345,6');
    expect(screen.queryByText(UNREADABLE)).not.toBeInTheDocument();
    await press('Guardar cambios');
    expect(mockUpdateRecord).toHaveBeenCalledTimes(1);
  });

  it('are not saved when Total del plan cannot be read, while it shows', async () => {
    type(total(), '1.2345');
    await press('Guardar cambios');

    expect(total()).toHaveFocus();
    expect(total()).toHaveAccessibleDescription(UNREADABLE);
    expect(mockUpdateRecord).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('switch', { name: /Contar pagos/ }));
    await press('Guardar cambios');
    expect(mockUpdateRecord).toHaveBeenCalledTimes(1);
  });

  it('are not saved when Importe is zero', async () => {
    type(amount(), '0,00');
    await press('Guardar cambios');

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Datos incompletos' }),
    );
    expect(amount()).toHaveFocus();
    expect(mockUpdateRecord).not.toHaveBeenCalled();
  });
});

describe('the date for new records', () => {
  const date = () => screen.getByLabelText('Fecha de generación');
  const type = (value: string) =>
    fireEvent.change(date(), { target: { value } });
  const generate = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Generar registros' }));

  beforeEach(async () => {
    await act(async () => {
      render(<RecurringRecords />);
    });
  });

  it('stays the same while its year is typed', () => {
    for (const day of [
      '0002-11-24',
      '0020-11-24',
      '0202-11-24',
      '2026-11-24',
    ]) {
      type(day);
      expect(date()).toHaveValue(day);
    }
    generate();
    expect(mockGenerateRecords).toHaveBeenCalledWith('2026-11-24');
  });

  it('leaves the letters to the shortcuts on its button', () => {
    const button = screen.getByRole('button', { name: 'Generar registros' });
    expect(isTyping(button)).toBe(false);
    expect(isTyping(date())).toBe(true);
  });

  it.each(['', '0930-11-24'])('makes no records when it is "%s"', (day) => {
    type(day);
    expect(date()).toHaveValue(day);
    generate();
    expect(mockGenerateRecords).not.toHaveBeenCalled();
  });
});
