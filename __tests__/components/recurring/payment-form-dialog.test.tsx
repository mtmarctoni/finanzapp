import { act, fireEvent, render, screen } from '@testing-library/react';

import { PaymentFormDialog } from '@/components/recurring/payment-form-dialog';
import type { Entry } from '@/types/finance';
import type { PaymentRecord } from '@/types/recurring';

import { payment } from './payment';

const mockToast = jest.fn();
jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));
jest.mock('@/components/shortcuts/page-change', () => ({
  GoLink: ({ children, ...props }: React.ComponentProps<'a'>) => (
    <a {...props}>{children}</a>
  ),
}));
// jsdom cannot open the list of Radix.
jest.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode[];
  }) => {
    const [trigger, content] = children as React.ReactElement<{
      'aria-label': string;
      children: React.ReactNode;
    }>[];
    return (
      <select
        aria-label={trigger.props['aria-label']}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      >
        {content.props.children}
      </select>
    );
  },
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children: React.ReactNode;
  }) => <option value={value}>{children}</option>,
}));

const fetchMock = jest.fn();
const onOpenChange = jest.fn();
const onSaved = jest.fn();

/** What the server answers to a save. */
let answer: { ok: boolean; status: number; body: unknown };
/** The payments that are there already. Null: they cannot be read. */
let payments: PaymentRecord[] | null;

beforeEach(() => {
  jest.clearAllMocks();
  answer = { ok: true, status: 200, body: { id: 'r1' } };
  payments = [];
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/options') {
      return { ok: true, json: async () => ({ tipo: ['Ocio'], tags: [] }) };
    }
    if (!init) return { ok: payments !== null, json: async () => payments };
    return {
      ok: answer.ok,
      status: answer.status,
      json: async () => answer.body,
    };
  });
  global.fetch = fetchMock;
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function open(record: PaymentRecord | null) {
  await act(async () => {
    render(
      <PaymentFormDialog
        open
        onOpenChange={onOpenChange}
        payment={record}
        onSaved={onSaved}
      />,
    );
  });
}

const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const repeat = (words: string) =>
  fireEvent.change(field('Se repite'), {
    target: {
      value: screen.getByRole<HTMLOptionElement>('option', { name: words })
        .value,
    },
  });
const save = async () =>
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: /Guardar cambios|Añadir registro/ }),
    );
  });
const saves = () =>
  fetchMock.mock.calls.filter(
    ([url, init]) => url === '/api/recurring' && init,
  );
const sent = () => JSON.parse(saves()[0][1].body);

/** A new payment with everything but its date. */
async function openNew() {
  await open(null);
  type('Nombre', 'Seguro coche');
  type('Importe', '420');
  fireEvent.click(screen.getByText('Seleccionar categoría'));
  await act(async () => {
    fireEvent.click(screen.getByRole('option', { name: 'Ocio' }));
  });
}

beforeAll(() => {
  // For the list of categories.
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

it('asks for the date of a new payment', async () => {
  await openNew();
  await save();

  expect(field('Próximo pago')).toHaveValue('');
  expect(field('Próximo pago')).toHaveFocus();
  expect(field('Próximo pago')).toHaveAccessibleDescription(
    'Di cuándo es el próximo pago.',
  );
  expect(saves()).toEqual([]);
});

it('says when it comes', async () => {
  await openNew();
  repeat('Cada año');
  type('Próximo pago', '2027-03-14');

  expect(
    screen.getByText('Vendrá el 14 mar 2027, el 14 mar 2028, el 14 mar 2029…'),
  ).toBeVisible();

  await save();
  expect(saves()[0][1].method).toBe('POST');
  expect(sent()).toMatchObject({
    name: 'Seguro coche',
    tipo: 'Ocio',
    importe: 420,
    every_n: 12,
    unit: 'month',
    first_dates: ['2027-03-14'],
    ends_on: null,
  });
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it('leaves a payment on the 31st on the 31st', async () => {
  await open(
    payment({ first_dates: ['2027-01-31'], next_dates: ['2027-02-28'] }),
  );
  expect(field('Próximo pago')).toHaveValue('2027-02-28');
  expect(
    screen.getByText('Vendrá el 28 feb 2027, el 31 mar 2027, el 30 abr 2027…'),
  ).toBeVisible();
  expect(screen.queryByText(/elige un día 31/)).not.toBeInTheDocument();

  type('Importe', '35');
  await save();
  expect(saves()[0][1].method).toBe('PUT');
  expect(sent()).toMatchObject({
    id: 'r1',
    importe: 35,
    first_dates: ['2027-01-31'],
  });
});

it('says how to get the last day of each month', async () => {
  const HINT = 'Para el último día de cada mes, elige un día 31.';
  await openNew();
  type('Próximo pago', '2027-02-28');
  expect(screen.getByText(HINT)).toBeVisible();

  repeat('Cada año');
  expect(screen.queryByText(HINT)).not.toBeInTheDocument();

  repeat('Cada mes');
  type('Próximo pago', '2027-01-31');
  expect(screen.queryByText(HINT)).not.toBeInTheDocument();
});

it('says nothing while a year is typed', async () => {
  const error = jest.spyOn(console, 'error');
  await openNew();
  repeat('Cada año');
  for (const day of ['0002-03-14', '0020-03-14', '0202-03-14']) {
    type('Próximo pago', day);
    expect(field('Próximo pago')).toHaveValue(day);
    expect(screen.queryByText(/Vendrá/)).not.toBeInTheDocument();
  }
  expect(error).not.toHaveBeenCalled();

  await save();
  expect(field('Próximo pago')).toHaveAccessibleDescription(
    'Elige un día entre el 1 ene 2027 y el 31 dic 2099.',
  );
  expect(saves()).toEqual([]);
});

it('asks for the other day of "2 veces al mes"', async () => {
  await open(payment());
  expect(screen.queryByLabelText('Y el otro')).not.toBeInTheDocument();
  repeat('2 veces al mes');
  await save();

  expect(field('Y el otro')).toHaveFocus();
  expect(field('Y el otro')).toHaveAccessibleDescription(
    'Di cuándo es el próximo pago.',
  );
  expect(saves()).toEqual([]);

  type('Y el otro', '2027-01-21');
  expect(
    screen.getByText('Vendrá el 7 ene 2027, el 21 ene 2027, el 7 feb 2027…'),
  ).toBeVisible();
  await save();
  expect(sent()).toMatchObject({
    every_n: 1,
    unit: 'month',
    first_dates: ['2027-01-07', '2027-01-21'],
  });
});

it('sends 3 months for "Otro…"', async () => {
  await openNew();
  repeat('Otro…');
  expect(field('Cada cuántas semanas o meses')).toHaveValue('2');
  expect(field('Semanas o meses')).toHaveDisplayValue('semanas');

  type('Cada cuántas semanas o meses', '3');
  fireEvent.change(field('Semanas o meses'), { target: { value: 'month' } });
  type('Próximo pago', '2027-01-20');
  expect(
    screen.getByText('Vendrá el 20 ene 2027, el 20 abr 2027, el 20 jul 2027…'),
  ).toBeVisible();
  await save();
  expect(sent()).toMatchObject({ every_n: 3, unit: 'month' });
});

it.each(['', '0', '61'])('does not send "%s" weeks', async (weeks) => {
  await openNew();
  repeat('Otro…');
  type('Próximo pago', '2027-01-20');
  type('Cada cuántas semanas o meses', weeks);
  expect(screen.queryByText(/Vendrá/)).not.toBeInTheDocument();
  await save();

  expect(field('Cada cuántas semanas o meses')).toHaveFocus();
  expect(field('Cada cuántas semanas o meses')).toHaveAccessibleDescription(
    'Escribe un número del 1 al 60.',
  );
  expect(saves()).toEqual([]);
});

it('shows the whole amount and the half', async () => {
  await open(payment({ amount: 100, plataforma_pago: 'Joyntlanda' }));

  expect(field('Importe')).toHaveValue('200');
  expect(screen.getByText(/^Tu parte:/)).toHaveTextContent(
    'Tu parte: 100,00 €',
  );
  await save();
  expect(sent()).toMatchObject({ importe: 200 });
});

it('counts what is left of a plan', async () => {
  await open(
    payment({
      amount: 100,
      cuenta_pagos: true,
      plan_total: 1200,
      paid: 1000,
      last_date: '2027-02-07',
    }),
  );

  expect(
    screen.getByText('Vendrá el 7 ene 2027 y el 7 feb 2027.'),
  ).toBeVisible();
});

it('stops at the last day', async () => {
  await open(payment());
  type('Termina (opcional)', '2027-02-07');
  expect(
    screen.getByText('Vendrá el 7 ene 2027 y el 7 feb 2027.'),
  ).toBeVisible();

  await save();
  expect(sent()).toMatchObject({ ends_on: '2027-02-07' });
});

it('leaves a paid plan as it is, and a payment without a date too', async () => {
  await open(
    payment({
      amount: 100,
      cuenta_pagos: true,
      plan_total: 1200,
      paid: 1200,
      next_dates: [null],
    }),
  );
  expect(field('Próximo pago')).toHaveValue('');
  expect(screen.getByText('Ya no vendrá más.')).toBeVisible();
  await save();
  expect(sent()).toMatchObject({ first_dates: ['2027-01-07'] });
});

it('keeps the rhythm of an old payment without a date', async () => {
  await open(payment({ every_n: 12, first_dates: [], next_dates: [] }));
  expect(field('Se repite')).toHaveDisplayValue('Cada año');
  expect(screen.queryByText(/vendrá/i)).not.toBeInTheDocument();
  await save();
  expect(sent()).toMatchObject({ every_n: 12, first_dates: [] });
});

it('says until when it is saved', async () => {
  await open(
    payment({ saved_until: '2027-01-20', next_dates: ['2027-02-20'] }),
  );
  expect(screen.getByText('Guardado hasta el 20 ene 2027')).toBeVisible();
});

it('warns about another name for a payment that counts', async () => {
  const WARNING =
    'Los pagos de antes de 2027 se cuentan por el nombre. Con otro nombre dejan de contar.';
  await open(payment({ cuenta_pagos: true }));
  expect(screen.queryByText(WARNING)).not.toBeInTheDocument();

  type('Nombre', 'Gimnasio Centro');
  expect(screen.getByText(WARNING)).toBeVisible();
});

it('shows what the server refuses and stays open', async () => {
  const error = 'Termina antes del próximo pago.';
  answer = { ok: false, status: 422, body: { error } };
  await open(payment());
  await save();

  expect(screen.getByRole('alert')).toHaveTextContent(error);
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
});

it.each([401, 500])('shows no English after a %s', async (status) => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  answer = { ok: false, status, body: { error: 'Unauthorized' } };
  await open(payment());
  await save();

  expect(screen.getByRole('alert')).toHaveTextContent(
    'No se ha podido guardar. Inténtalo otra vez.',
  );
});

it('stops an amount that the database cannot hold', async () => {
  await open(payment());
  type('Importe', '10000000');
  await save();

  expect(field('Importe')).toHaveFocus();
  expect(field('Importe')).toHaveAccessibleDescription(
    'El importe es demasiado alto.',
  );
  expect(saves()).toEqual([]);
});

it('limits each text to what can be stored', async () => {
  await open(payment());
  for (const [label, length] of [
    ['Nombre', 255],
    ['Plataforma de pago', 50],
    ['Quién', 255],
    ['Comercio', 255],
    ['Nota', 255],
  ] as const) {
    expect(field(label)).toHaveAttribute('maxlength', String(length));
  }
});

describe('from an entry', () => {
  const insurance: Entry = {
    id: 'e1',
    fecha: '2026-03-14T00:00:00.000Z',
    tipo: 'Coche',
    accion: 'Gasto',
    que: 'Seguro coche',
    plataforma_pago: 'Banco',
    cantidad: 420,
    detalle1: 'Póliza anual',
    detalle2: 'Aseguradora Ejemplo',
    quien: 'Marta',
    tags: ['coche'],
    dato_valor: null,
    dato_unidad: null,
    created_at: '2026-03-14T00:00:00.000Z',
    updated_at: '2026-03-14T00:00:00.000Z',
  };

  async function openFrom(entry: Partial<Entry> = {}) {
    await act(async () => {
      render(
        <PaymentFormDialog
          open
          onOpenChange={onOpenChange}
          payment={null}
          fromEntry={{ ...insurance, ...entry }}
          onSaved={onSaved}
        />,
      );
    });
  }

  it('fills in the payment from the entry', async () => {
    await openFrom();
    expect(field('Se repite')).toHaveDisplayValue('Cada mes');
    expect(field('Próximo pago')).toHaveValue('2027-01-14');

    repeat('Cada año');
    expect(field('Próximo pago')).toHaveValue('2027-03-14');
    expect(
      screen.getByText(
        'Vendrá el 14 mar 2027, el 14 mar 2028, el 14 mar 2029…',
      ),
    ).toBeVisible();

    await save();
    expect(saves()[0][1].method).toBe('POST');
    expect(sent()).toEqual({
      name: 'Seguro coche',
      accion: 'Gasto',
      tipo: 'Coche',
      detalle1: 'Póliza anual',
      detalle2: 'Aseguradora Ejemplo',
      quien: 'Marta',
      importe: 420,
      active: true,
      plataforma_pago: 'Banco',
      tags: ['coche'],
      cuenta_pagos: false,
      plan_total: null,
      every_n: 12,
      unit: 'month',
      first_dates: ['2026-03-14'],
      ends_on: null,
      entry_id: 'e1',
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('sends another day when it was typed', async () => {
    await openFrom();
    type('Próximo pago', '2027-03-20');
    repeat('Cada año');
    expect(field('Próximo pago')).toHaveValue('2027-03-20');
    await save();

    expect(sent()).toMatchObject({
      every_n: 12,
      first_dates: ['2027-03-20'],
      entry_id: 'e1',
    });
  });

  it('sends the day that was typed when only another rhythm showed it', async () => {
    await openFrom();
    repeat('Cada año');
    type('Próximo pago', '2027-01-14');
    await save();
    expect(sent()).toMatchObject({ first_dates: ['2027-01-14'] });
  });

  it('works the day out again for each number of "Otro…"', async () => {
    await openFrom();
    repeat('Otro…');
    // Every 14 days from Saturday 14 March 2026.
    expect(field('Próximo pago')).toHaveValue('2027-01-02');
    type('Cada cuántas semanas o meses', '');
    type('Cada cuántas semanas o meses', '3');
    fireEvent.change(field('Semanas o meses'), { target: { value: 'month' } });
    expect(field('Próximo pago')).toHaveValue('2027-03-14');
    await save();
    expect(sent()).toMatchObject({
      every_n: 3,
      unit: 'month',
      first_dates: ['2026-03-14'],
    });
  });

  it('asks for the other day of the month, and keeps the day of the entry', async () => {
    await openFrom();
    repeat('2 veces al mes');
    expect(field('Y el otro')).toHaveValue('');
    type('Y el otro', '2027-01-28');
    await save();
    expect(sent()).toMatchObject({
      first_dates: ['2026-03-14', '2027-01-28'],
    });
  });

  it('takes the UTC day, as the link does, and the day after it', async () => {
    await openFrom({ fecha: '2027-01-31T23:30:00.000Z' });
    expect(field('Próximo pago')).toHaveValue('2027-02-28');
    await save();
    expect(sent()).toMatchObject({ first_dates: ['2027-01-31'] });
  });

  it('takes the whole amount of a shared entry', async () => {
    await openFrom({
      plataforma_pago: 'Joyntlanda',
      // The API gives a text.
      cantidad: '100' as unknown as number,
    });
    expect(field('Importe')).toHaveValue('200');
    await save();
    expect(sent()).toMatchObject({ importe: 200 });
  });

  it('can save an entry without a shop, a note, a platform or tags', async () => {
    await openFrom({
      detalle1: null,
      detalle2: null,
      plataforma_pago: '',
      quien: '',
      tags: [],
    });
    await save();
    expect(sent()).toMatchObject({
      detalle1: '',
      detalle2: '',
      plataforma_pago: 'any',
      quien: 'Yo',
      tags: [],
    });
  });

  it('asks for the amount of an entry of 0 €', async () => {
    await openFrom({ cantidad: 0 });
    await save();
    expect(field('Importe')).toHaveFocus();
    expect(saves()).toEqual([]);
  });

  it('says that the name is there already, and still saves', async () => {
    payments = [
      payment({ id: 'r1', name: 'Seguro coche', accion: 'Ingreso' }),
      payment({ id: 'r2', name: 'SEGURO COCHE' }),
    ];
    await openFrom();
    const link = screen.getByRole('link', { name: '«SEGURO COCHE»' });
    expect(link).toHaveAttribute('href', '/recurring/all?pago=r2');
    expect(link.parentElement).toHaveTextContent(
      'Ya hay un pago que se llama «SEGURO COCHE».',
    );

    type('Nombre', 'Seguro viaje');
    expect(screen.queryByText(/Ya hay un pago/)).not.toBeInTheDocument();
    type('Nombre', 'Seguro coche');
    await save();
    expect(sent()).toMatchObject({ name: 'Seguro coche', entry_id: 'e1' });
  });

  it('works without the list of payments', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    payments = null;
    await openFrom();
    expect(screen.queryByText(/Ya hay un pago/)).not.toBeInTheDocument();
    await save();
    expect(saves()).toHaveLength(1);
  });
});
