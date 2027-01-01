import { act, fireEvent, render, screen } from '@testing-library/react';

import RecurringRecords from '@/components/recurring-records';

import { payment } from './payment';

jest.mock('next/navigation', () => ({
  usePathname: () => '/recurring/all',
  useRouter: () => ({ push: jest.fn() }),
}));

const mockToast = jest.fn();
const mockRecords = [
  payment(),
  payment({
    id: 'r2',
    name: 'Netflix',
    amount: 12.345,
    cuenta_pagos: true,
    plan_total: 1299.5,
  }),
];
/** What the form has sent. */
const sent = () =>
  jest
    .mocked(global.fetch)
    .mock.calls.filter(([url]) => url === '/api/recurring')
    .map(([, options]) => JSON.parse(options?.body as string));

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
    fetchRecurringRecords: jest.fn(),
    deleteRecord: jest.fn(),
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
    render(<RecurringRecords today="2027-01-05" />);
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
  expect(sent()).toEqual([]);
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

    expect(sent()).toEqual([
      expect.objectContaining({
        id: 'r2',
        importe: 12.345,
        plan_total: 1299.5,
      }),
    ]);
  });

  it('are not saved when Importe cannot be read', async () => {
    type(amount(), '1.34,56');
    expect(screen.queryByText(UNREADABLE)).not.toBeInTheDocument();
    await press('Guardar cambios');

    expect(amount()).toHaveValue('1.34,56');
    expect(amount()).toHaveFocus();
    expect(amount()).toHaveAccessibleDescription(UNREADABLE);
    expect(sent()).toEqual([]);
    expect(mockToast).not.toHaveBeenCalled();

    type(amount(), '1.345,6');
    expect(screen.queryByText(UNREADABLE)).not.toBeInTheDocument();
    await press('Guardar cambios');
    expect(sent()).toHaveLength(1);
  });

  it('are not saved when Total del plan cannot be read, while it shows', async () => {
    type(total(), '1.2345');
    await press('Guardar cambios');

    expect(total()).toHaveFocus();
    expect(total()).toHaveAccessibleDescription(UNREADABLE);
    expect(sent()).toEqual([]);

    fireEvent.click(screen.getByRole('switch', { name: /Contar pagos/ }));
    await press('Guardar cambios');
    expect(sent()).toHaveLength(1);
  });

  it('are not saved when Importe is zero', async () => {
    type(amount(), '0,00');
    await press('Guardar cambios');

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Datos incompletos' }),
    );
    expect(amount()).toHaveFocus();
    expect(sent()).toEqual([]);
  });
});
