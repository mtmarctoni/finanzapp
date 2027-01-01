import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import RecurringRecords from '@/components/recurring-records';
import type { PaymentRecord } from '@/types/recurring';

import { payment } from './payment';

jest.mock('next/navigation', () => ({
  usePathname: () => '/recurring/all',
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/hooks/use-toast', () => {
  const toast = jest.fn();
  return { useToast: () => ({ toast }) };
});
let mockWide = false;
jest.mock('@/components/recurring/use-is-wide', () => ({
  useIsWide: () => mockWide,
}));

const ROBOT = payment({
  id: 'r1',
  name: 'Robot de cocina',
  amount: 100,
  cuenta_pagos: true,
  plan_total: 1200,
  paid: 1000,
  last_date: '2027-02-07',
  year_total: 200,
});
const SHARED = payment({
  id: 'r2',
  name: 'Súper compartido',
  amount: 100,
  plataforma_pago: 'Joyntlanda',
  first_dates: ['2027-01-10'],
  next_dates: ['2027-01-10'],
  year_total: 1200,
});
const INSURANCE = payment({
  id: 'r3',
  name: 'Seguro coche',
  amount: 420,
  every_n: 12,
  first_dates: [],
  next_dates: [],
  year_total: 0,
});
const FILMS = payment({
  id: 'r4',
  name: 'Películas',
  active: false,
  first_dates: ['2027-01-06'],
  next_dates: ['2027-01-06'],
  year_total: 0,
});
const PAID = payment({
  id: 'r5',
  name: 'Lavadora',
  next_dates: [null],
  year_total: 0,
});
const SALARY = payment({
  id: 'r6',
  name: 'Nómina',
  accion: 'Ingreso',
  amount: 1100,
  plataforma_pago: 'any',
  first_dates: ['2027-01-15', '2027-01-05'],
  next_dates: ['2027-01-15', '2027-01-05'],
});

const fetchMock = jest.fn();

async function show(records: PaymentRecord[], pago?: string) {
  fetchMock.mockResolvedValue({ ok: true, json: async () => records });
  global.fetch = fetchMock;
  await act(async () => {
    render(<RecurringRecords today="2027-01-05" pago={pago} />);
  });
}

const row = (name: string) =>
  screen.getByRole('button', { name: `Ver ${name}` });
const names = () =>
  screen
    .getAllByRole('button', { name: /^Ver / })
    .map((button) => button.getAttribute('aria-label')?.slice(4));

beforeEach(() => {
  mockWide = false;
  fetchMock.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('says the rhythm and the next date of each payment', async () => {
  await show([ROBOT, SHARED, INSURANCE, FILMS, PAID, SALARY]);

  expect(row('Robot de cocina')).toHaveTextContent(
    'Cada mes, día 7 · acaba el 7 feb 2027 · Tarjeta',
  );
  expect(row('Robot de cocina')).toHaveTextContent(/-100,00 €7 ene$/);
  expect(row('Súper compartido')).toHaveTextContent(
    'Cada mes, día 10 · tu parte 100,00 € · Joyntlanda',
  );
  expect(row('Súper compartido')).toHaveTextContent('-200,00 €');
  expect(row('Seguro coche')).toHaveTextContent(/Cada año · .*Sin fecha$/);
  expect(row('Películas')).toHaveTextContent(/Pausado$/);
  expect(row('Lavadora')).toHaveTextContent(/Terminado$/);
  expect(row('Nómina')).toHaveTextContent(
    /2 veces al mes, días 5 y 15\+1\.100,00 €Hoy$/,
  );
});

it('says the same in the side panel', async () => {
  mockWide = true;
  await show([SHARED]);

  const panel = within(screen.getByRole('complementary'));
  expect(
    panel.getByText(/^Cada mes, día 10 · tu parte 100,00/),
  ).toHaveTextContent('Cada mes, día 10 · tu parte 100,00 € · próximo 10 ene');
});

it('sorts by the next date, without a date last', async () => {
  await show([SHARED, INSURANCE, PAID, FILMS, ROBOT, SALARY]);

  expect(screen.getByRole('button', { name: 'Por fecha' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(names()).toEqual([
    'Nómina',
    'Robot de cocina',
    'Súper compartido',
    'Lavadora',
    'Películas',
    'Seguro coche',
  ]);
});

it('works out the cards from the next 12 months', async () => {
  await show([
    SHARED,
    payment({
      id: 'r7',
      name: 'Seguro coche',
      amount: 420,
      next_dates: ['2027-01-09'],
      year_total: 420,
    }),
    payment({ ...SALARY, year_total: 26400 }),
  ]);

  const cards = screen.getByRole('region', { name: 'Resumen' });
  expect(cards).toHaveTextContent(/Comprometido al mes135,00€/);
  expect(cards).toHaveTextContent(/neto \+2\.065,00€/);
  expect(cards).toHaveTextContent(/Ingresos fijos\+2\.200,00€/);
  // Not the income of today.
  expect(cards).toHaveTextContent(/Próximo cargo9 eneSeguro coche/);
});

it('opens the payment of the address', async () => {
  await show([ROBOT, SHARED], 'r2');

  expect(
    within(screen.getByRole('dialog')).getByRole('heading', {
      name: 'Súper compartido',
    }),
  ).toBeVisible();
});

it('shows it beside the list on a wide screen', async () => {
  mockWide = true;
  await show([ROBOT, SHARED], 'r2');

  expect(row('Súper compartido')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('opens no other payment when that one is gone', async () => {
  await show([ROBOT, SHARED], 'r9');

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('says what a delete takes away', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  await show([payment()]);
  fireEvent.click(row('Gimnasio'));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));

  expect(confirm).toHaveBeenCalledWith(
    '¿Eliminar "Gimnasio"? También desaparece de los meses anteriores, y sus registros se quedan. Si ya no viene, mejor páusalo o ponle un final.',
  );
});

it('has the two tabs, and marks the one that is open', async () => {
  await show([]);

  const tabs = within(screen.getByRole('navigation', { name: 'Recurrentes' }));
  expect(tabs.getByRole('link', { name: 'Mes' })).toHaveAttribute(
    'href',
    '/recurring',
  );
  const all = tabs.getByRole('link', { name: 'Todos' });
  expect(all).toHaveAttribute('href', '/recurring/all');
  expect(all).toHaveAttribute('aria-current', 'page');
});

it('loads the list again after a save', async () => {
  await show([payment()]);
  fireEvent.click(row('Gimnasio'));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  });
  fetchMock.mockClear();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  });

  expect(fetchMock.mock.calls.map(([, options]) => options?.method)).toEqual([
    'PUT',
    undefined,
  ]);
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
});
