import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { MonthView } from '@/components/recurring/month-view';
import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
import { UNDO_WINDOW_MS } from '@/hooks/use-pending-delete';
import { storedOf } from '@/lib/recurring/amount';
import { buildMonth } from '@/lib/recurring/month';
import type { Payment } from '@/lib/recurring/repo';
import type {
  Month,
  MonthRow,
  SavedMonth,
  SaveRequest,
} from '@/types/recurring';

import { YEAR_LIST } from '../../lib/recurring/year-list';

import { payment } from './payment';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/recurring',
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated' }),
}));
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: jest.fn() }),
}));
const mockToast = jest.fn();
const mockDismiss = jest.fn();
jest.mock('@/hooks/use-toast', () => {
  const toast = (message: unknown) => {
    mockToast(message);
    return { dismiss: mockDismiss };
  };
  return { toast, useToast: () => ({ toast }) };
});

/** Ticks and amounts are kept outside the page, so each test has payments of its own. */
let test = 0;
beforeEach(() => {
  test += 1;
  jest.clearAllMocks();
  Element.prototype.scrollIntoView = jest.fn();
  window.history.pushState(null, '', `/recurring?prueba=${test}`);
});
afterEach(() => jest.useRealTimers());

const idOf = (name: string) =>
  `t${test}-${YEAR_LIST.findIndex((p) => p.name === name)}`;

/** The invented year of the plan, on 5 January 2027. */
function month(mes = '2027-01'): Month {
  const payments: Payment[] = YEAR_LIST.map(({ importe, ...listed }, index) => {
    const robot = listed.name === 'Robot de cocina';
    return {
      ...listed,
      id: `t${test}-${index}`,
      tipo: 'Casa',
      detalle2: '',
      quien: 'Yo',
      tags: [],
      amount: storedOf(importe, listed),
      cuenta_pagos: robot,
      plan_total: robot ? 1200 : null,
      refused_entries: [],
      lines: [],
    };
  });
  const found = (id: string, que: string, dia: string, cantidad: number) => ({
    id,
    que,
    dia,
    cantidad,
    accion: 'Gasto',
    tipo: 'Casa',
    plataforma_pago: 'Banco',
    detalle1: null,
    detalle2: null,
  });
  return {
    ...buildMonth({
      mes,
      today: '2027-01-05',
      payments,
      entries: [
        found('e1', 'Alquiler', '2027-01-01', 850),
        found('e2', 'Internet', '2027-01-04', 42),
      ],
      counted: new Map([
        [
          idOf('Robot de cocina'),
          Array.from({ length: 10 }, (_, i) => ({
            id: `r${i}`,
            dia: `2026-${String(i + 3).padStart(2, '0')}-07`,
            whole: 100,
          })),
        ],
      ]),
    }),
    payments: payments.map((p) =>
      payment({ id: p.id, name: p.name, first_dates: p.first_dates }),
    ),
  };
}

/** The month with other fields for the first row of one payment. */
function withRow(name: string, fields: Partial<MonthRow>): Month {
  const built = month();
  const at = built.rows.findIndex((r) => r.name === name);
  return {
    ...built,
    rows: built.rows.with(at, { ...built.rows[at], ...fields }),
  };
}

const answer = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const SAVED: SavedMonth = {
  saved: 18,
  confirmed: 2,
  new_amounts: [],
  undo: { entries: ['n1', 'n2'], found: ['e1', 'e2'] },
};

/** What the server answers, by method. GET gives the month. */
let respond: (method: string, url: string) => unknown;
function serve(shown: Month, others: Record<string, unknown> = {}) {
  respond = (method) => others[method] ?? answer(shown);
  global.fetch = jest.fn(async (url: string, init?: RequestInit) =>
    url === '/api/options'
      ? answer({ tipo: [], tags: [] })
      : respond(init?.method ?? 'GET', url),
  ) as unknown as typeof fetch;
}
const sent = (method: string) =>
  jest
    .mocked(global.fetch)
    .mock.calls.filter(([, init]) => init?.method === method)
    .map(([url, init]) => ({
      url,
      body: JSON.parse(init?.body as string) as unknown,
    }));

async function show(mes = '2027-01') {
  let page!: ReturnType<typeof render>;
  await act(async () => {
    page = render(
      <>
        <MonthView mes={mes} last="2032-01" />
        <KeyboardShortcuts />
      </>,
    );
  });
  return page;
}

const tick = (row: string) =>
  screen.getByRole('checkbox', { name: `Guardar ${row}` });
const amount = (row: string) =>
  screen.getByRole<HTMLInputElement>('textbox', { name: `Importe de ${row}` });
const LUZ = 'Luz, 12 de enero';
const AGUA = 'Agua, 20 de enero';
const type = (row: string, value: string) =>
  fireEvent.change(amount(row), { target: { value } });
const press = async (name: string | RegExp) =>
  await act(async () => fireEvent.click(screen.getByRole('button', { name })));
const text = () => document.body.textContent.replaceAll('\u00a0', ' ');
const sum = (label: string) =>
  screen
    .getByText(label)
    .parentElement?.querySelector('dd')
    ?.textContent.replaceAll('\u00a0', ' ');
const lastToast = () =>
  mockToast.mock.lastCall?.[0] as {
    title: string;
    description?: string;
    action: React.ReactElement<{ onClick: () => void }>;
  };

it('shows the five sums in whole euros', async () => {
  serve(month());
  await show();
  expect(sum('Ingresos')).toBe('2.200 €');
  expect(sum('− Gastos')).toBe('2.185 €');
  expect(sum('= Ahorro')).toBe('15 €');
  expect(sum('− Inversión')).toBe('400 €');
  expect(sum('= Libre')).toBe('-385 €');
  type(LUZ, '51,37');
  expect(sum('= Libre')).toBe('-388 €');
});

it('never shows a zero with a minus sign', async () => {
  const shown = month();
  serve({ ...shown, rows: [{ ...shown.rows[0], importe: 0.3 }] });
  await show();
  expect(sum('= Ahorro')).toBe('0 €');
});

it('saves the ticked rows', async () => {
  const january = month();
  serve(january, { POST: answer(SAVED) });
  await show();
  expect(text()).toContain('19 pagos');
  fireEvent.click(tick(AGUA));
  type(LUZ, '51,37');
  expect(text()).toContain('Entran 2.200,00 € y salen 1.660,25 €');
  type(LUZ, '48');
  expect(text()).toContain('Entran 2.200,00 € y salen 1.656,88 €');
  type(LUZ, '51,37');
  await press(/^Guardar 18 pagos/);

  const [{ url, body }] = sent('POST');
  const request = body as SaveRequest;
  expect(url).toBe('/api/recurring/month');
  expect(request.mes).toBe('2027-01');
  expect(request.rows).toHaveLength(18);
  expect(request.rows).toContainEqual({
    record_id: idOf('Luz'),
    due_date: '2027-01-12',
    seen: 48,
    importe: 51.37,
  });
  expect(request.rows).toContainEqual({
    record_id: idOf('Súper compartido'),
    due_date: '2027-01-10',
    seen: 200,
    importe: 200,
  });
  expect(request.rows.some((r) => r.record_id === idOf('Agua'))).toBe(false);
  expect(request.found).toEqual([
    { record_id: idOf('Alquiler'), due_date: '2027-01-01', entry_id: 'e1' },
    { record_id: idOf('Internet'), due_date: '2027-01-03', entry_id: 'e2' },
  ]);
  expect(lastToast().title).toBe('18 pagos guardados en enero');
});

it.each([
  ['0', 'Escribe un importe mayor que 0.'],
  ['', 'Escribe un importe mayor que 0.'],
  ['1.2.3', 'Número no válido. Escríbelo así: 1.234,56'],
])(
  'stops at an amount of 0, or one that cannot be read: "%s"',
  async (typed, error) => {
    serve(month());
    await show();
    type(LUZ, typed);
    await press(/^Guardar 19 pagos/);
    expect(amount(LUZ)).toHaveFocus();
    expect(amount(LUZ)).toHaveAccessibleDescription(error);
    expect(sent('POST')).toEqual([]);

    // The sentence goes as soon as the amount is right.
    type(LUZ, '51,37');
    expect(amount(LUZ)).not.toHaveAccessibleDescription(error);
    type(LUZ, typed);

    // Without its tick it stops nothing.
    fireEvent.click(tick(LUZ));
    await press(/^Guardar 18 pagos/);
    expect(sent('POST')).toHaveLength(1);
  },
);

it('sends one request for two quick presses', async () => {
  const january = month();
  serve(january, { POST: answer(SAVED) });
  await show();
  const button = screen.getByRole('button', { name: /^Guardar 19 pagos/ });
  // The new rows do not come yet: the old ones are still on screen.
  respond = async (method) =>
    await (method === 'GET' ? new Promise(() => {}) : answer(SAVED));
  act(() => {
    button.click();
    button.click();
  });
  await act(async () => {});
  expect(lastToast().title).toBe('18 pagos guardados en enero');
  expect(button.closest('[aria-busy="true"]')).not.toBeNull();
  await act(async () => {
    button.click();
    fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true });
  });
  expect(sent('POST')).toHaveLength(1);
});

it('can send again after a save that failed', async () => {
  serve(month(), { POST: answer({ error: 'x' }, 500) });
  await show();
  await press(/^Guardar 19 pagos/);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'No se ha podido guardar. Inténtalo otra vez.',
  );
  await press(/^Guardar 19 pagos/);
  expect(sent('POST')).toHaveLength(2);
});

it('keeps ticks and amounts when the list has changed', async () => {
  const error = 'La lista ha cambiado. Revísala y guarda otra vez.';
  serve(month(), { POST: answer({ error }, 409) });
  await show();
  fireEvent.click(tick(AGUA));
  type(LUZ, '51,37');
  await press(/^Guardar 18 pagos/);
  expect(screen.getByRole('alert')).toHaveTextContent(error);
  expect(tick(AGUA)).not.toBeChecked();
  expect(amount(LUZ)).toHaveValue('51,37');
});

it('keeps them after another page', async () => {
  serve(month());
  const page = await show();
  fireEvent.click(tick(AGUA));
  type(LUZ, '51,37');
  page.unmount();
  serve(withRow('Comunidad', { importe: 71 }));
  await show();
  expect(tick(AGUA)).not.toBeChecked();
  expect(tick(LUZ)).toBeChecked();
  expect(amount(LUZ)).toHaveValue('51,37');
  // Not touched: the new amount shows.
  expect(amount('Comunidad, 5 de enero')).toHaveValue('71,00');
});

it('forgets an amount that was put back', async () => {
  serve(month());
  const page = await show();
  type(LUZ, '51,37');
  type(LUZ, '48');
  fireEvent.blur(amount(LUZ));
  page.unmount();
  serve(withRow('Luz', { importe: 52 }));
  await show();
  expect(amount(LUZ)).toHaveValue('52,00');
});

it('confirms what is there already', async () => {
  serve(month(), { POST: answer({ ...SAVED, saved: 0 }) });
  await show();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Marcar todos' }));
  expect(text()).toContain('2 pagos ya estaban en Registros');
  await press(/^Confirmar 2 pagos/);
  expect(sent('POST')[0].body).toMatchObject({
    rows: [],
    found: [{ entry_id: 'e1' }, { entry_id: 'e2' }],
  });
  expect(lastToast().title).toBe('2 pagos confirmados en enero');
});

it('names a new amount, and takes the save back', async () => {
  const new_amounts = [{ name: 'Luz', importe: 51.37 }];
  serve(month(), {
    POST: answer({ ...SAVED, new_amounts }),
    DELETE: answer({ success: true }),
  });
  const page = await show();
  await press(/^Guardar 19 pagos/);
  expect(lastToast().description?.replaceAll('\u00a0', ' ')).toBe(
    'Importe nuevo para la próxima vez: Luz 51,37 €',
  );
  const { onClick } = lastToast().action.props;
  page.unmount();
  await act(async () => {
    onClick();
    onClick();
  });
  expect(sent('DELETE')).toEqual([
    { url: '/api/recurring/month', body: SAVED.undo },
  ]);
});

it('says when the save could not be taken back', async () => {
  serve(month(), { POST: answer(SAVED), DELETE: answer({}, 500) });
  await show();
  await press(/^Guardar 19 pagos/);
  await act(async () => lastToast().action.props.onClick());
  expect(lastToast().title).toBe('No se ha podido deshacer.');
});

it('takes the message away after the time to undo', async () => {
  serve(month(), { POST: answer(SAVED) });
  await show();
  jest.useFakeTimers();
  await press(/^Guardar 19 pagos/);
  act(() => jest.advanceTimersByTime(UNDO_WINDOW_MS - 1));
  expect(mockDismiss).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1));
  expect(mockDismiss).toHaveBeenCalledTimes(1);
});

it('works with the keys alone', async () => {
  serve(month());
  await show();
  const key = (name: string, more: KeyboardEventInit = {}) => {
    const at = document.activeElement ?? document.body;
    const went = fireEvent.keyDown(at, { key: name, ...more });
    return fireEvent.keyUp(at, { key: name, ...more }) && went;
  };
  key('ArrowDown');
  const first = screen.getByRole('button', { name: 'Fondo indexado' });
  expect(first).toHaveFocus();

  // False: the browser does not press the button, and the page does not scroll.
  expect(key(' ')).toBe(false);
  expect(tick('Fondo indexado, 2 de enero')).not.toBeChecked();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  key(' ');
  expect(tick('Fondo indexado, 2 de enero')).toBeChecked();

  // Tab goes to what comes next in the page.
  const row = first.closest('[data-shortcut-row]') as HTMLElement;
  const stops = [...row.querySelectorAll<HTMLElement>('button, input')];
  const field = amount('Fondo indexado, 2 de enero');
  expect(stops[stops.indexOf(first) + 1]).toBe(field);

  act(() => field.focus());
  key('ArrowUp');
  expect(field).toHaveFocus();
  key('ArrowDown');
  const next = amount('Cripto, 4 de enero');
  expect(next).toHaveFocus();
  expect([next.selectionStart, next.selectionEnd]).toEqual([0, 5]);

  await act(async () => void key('Enter', { metaKey: true }));
  expect(sent('POST')).toHaveLength(1);
});

it('does nothing with Espacio on a row that is not open', async () => {
  serve(month());
  await show();
  const name = screen.getByRole('button', { name: 'Internet' });
  expect(fireEvent.keyDown(name, { key: ' ' })).toBe(false);
  expect(fireEvent.keyUp(name, { key: ' ' })).toBe(false);
  expect(mockPush).not.toHaveBeenCalled();
});

it('opens the payment of an open row, and the entry of a saved one', async () => {
  serve(month());
  await show();
  await press('Alquiler');
  expect(mockPush).toHaveBeenCalledWith('/edit/e1?volver=mes%3A2027-01');
  await press('Luz');
  const form = screen.getByRole('dialog', { name: 'Editar recurrente' });
  expect(within(form).getByLabelText('Nombre')).toHaveValue('Luz');
});

it.each([
  [
    'Este mes no',
    { state: 'open' },
    { action: 'skip', due_date: '2027-01-12' },
  ],
  [
    'Sí viene',
    { state: 'skipped' },
    { action: 'unskip', due_date: '2027-01-12' },
  ],
  [
    'No es este',
    {
      state: 'saved',
      entry: { id: 'e9', dia: '2027-01-13', was_there: true },
    },
    { action: 'refuse', entry_id: 'e9' },
  ],
  [
    'Sí es este',
    { state: 'open', refused: { id: 'e9', dia: '2027-01-13' } },
    { action: 'accept', entry_id: 'e9' },
  ],
] as [string, Partial<MonthRow>, object][])(
  'sends %s',
  async (label, fields, body) => {
    const shown = withRow('Luz', fields);
    // Only this row: the ones of Alquiler and Internet have "No es este" too.
    serve(
      { ...shown, rows: shown.rows.filter((r) => r.name === 'Luz') },
      { PUT: answer({ success: true }) },
    );
    await show();
    if (label === 'Este mes no') fireEvent.click(tick(LUZ));
    await press(label);
    expect(sent('PUT')).toEqual([
      {
        url: '/api/recurring/month/row',
        body: { record_id: idOf('Luz'), ...body },
      },
    ]);
  },
);

it('offers "Este mes no" without a tick, and then forgets what was kept', async () => {
  serve(month(), { PUT: answer({ success: true }) });
  await show();
  expect(screen.queryByRole('button', { name: 'Este mes no' })).toBeNull();
  type(LUZ, '51,37');
  fireEvent.click(tick(LUZ));
  expect(text()).toContain('Se queda pendiente · Este mes no');
  await press('Este mes no');
  expect(tick(LUZ)).toBeChecked();
  expect(amount(LUZ)).toHaveValue('48,00');
});

it('only shows a month that has not begun', async () => {
  serve(month('2027-02'));
  await show('2027-02');
  expect(text()).toContain(
    'Lo que vendrá en febrero. Podrás guardarlo desde el 1 de febrero.',
  );
  expect(screen.getByText('Previstos')).toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Guardar/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Este mes no' })).toBeNull();
});

it('names the payments without a date, and what is open in the month before', async () => {
  const shown = month('2027-02');
  const undated = payment({ id: 'u1', name: 'Caldera', first_dates: [] });
  const paused = payment({
    id: 'u2',
    name: 'Piscina',
    first_dates: [],
    active: false,
  });
  serve({ ...shown, payments: [undated, paused] });
  await show('2027-02');
  expect(text()).toContain('Sin fecha, y en ninguna suma: Caldera');
  expect(text()).not.toContain('Piscina');
  expect(
    screen.getByRole('link', { name: 'En enero faltan 19 pagos' }),
  ).toHaveAttribute('href', '/recurring?mes=2027-01');
  await press('Caldera');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('names what only waits for "Confirmar" in the month before', async () => {
  const before = { mes: '2027-01', missing: 0, unconfirmed: 2 };
  serve({ ...month('2027-02'), before });
  await show('2027-02');
  expect(
    screen.getByRole('link', { name: 'En enero quedan 2 pagos por confirmar' }),
  ).toBeInTheDocument();
});

it('says what stands under a name', async () => {
  serve(month());
  await show();
  expect(text()).toContain('Falta · Banco');
  expect(text()).toContain('Joyntlanda · tu parte 100,00 €');
  expect(text()).toContain('Pago 11 · quedarán 100,00 €');
  type('Robot de cocina, 7 de enero', '150');
  expect(text()).toContain('Pago 11 · quedarán 50,00 €');
  type('Robot de cocina, 7 de enero', '200');
  expect(text()).toContain('Pago 11, el último');
  expect(text()).toContain('Ya estaba en Registros, del 4 ene · No es este');
});

it('says so when all is saved, and when there is nothing', async () => {
  const saved = month().rows.map((r) => ({ ...r, state: 'saved' as const }));
  serve({ ...month(), rows: saved });
  const page = await show();
  expect(text()).toContain('Todo guardado en enero.');
  page.unmount();

  serve({ ...month(), rows: [] });
  const empty = await show();
  expect(text()).toContain('No hay pagos en enero.');
  empty.unmount();

  serve({ ...month(), rows: [], payments: [] });
  await show();
  expect(text()).toContain(
    'Todavía no hay pagos recurrentes. Crea uno con «Nuevo», o abre un registro y pulsa «Se repite».',
  );
});

it('loads the month again with "Reintentar"', async () => {
  const shown = month();
  serve(shown, { GET: answer({}, 500) });
  await show();
  expect(text()).toContain('No se ha podido cargar el mes.');
  serve(shown);
  await press('Reintentar');
  await waitFor(() => expect(amount(LUZ)).toHaveValue('48,00'));
});

it('opens the months beside it, and stops at both ends', async () => {
  serve(month());
  await show();
  expect(screen.getByRole('button', { name: 'Mes anterior' })).toBeDisabled();
  await press('Mes siguiente');
  expect(mockPush).toHaveBeenCalledWith('/recurring?mes=2027-02');
});
