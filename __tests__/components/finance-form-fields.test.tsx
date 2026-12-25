import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactElement, Ref } from 'react';

import { FinanceForm } from '@/components/finance-form';
import { createEntry, updateEntry } from '@/lib/actions';
import type { Entry } from '@/lib/definitions';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), back: jest.fn() }),
}));
const SIGNED_IN = { status: 'authenticated', data: { user: { id: 'u-1' } } };
let mockSession: object = SIGNED_IN;
jest.mock('next-auth/react', () => ({ useSession: () => mockSession }));
jest.mock('@/lib/actions', () => ({
  createEntry: jest.fn(),
  updateEntry: jest.fn(),
}));
jest.mock('@/hooks/use-pending-captures', () => ({
  refreshPendingCaptures: jest.fn(async () => {}),
}));
// A plain text box per combobox, labelled by its placeholder.
jest.mock('@/components/ui/combobox', () => ({
  Combobox: ({
    value,
    onChange,
    placeholder,
    preferTyped,
    ref,
    'aria-invalid': ariaInvalid,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    preferTyped?: boolean;
    ref?: Ref<HTMLInputElement>;
    'aria-invalid'?: boolean;
  }) => (
    <input
      ref={ref}
      aria-label={placeholder}
      aria-invalid={ariaInvalid}
      data-prefer-typed={preferTyped}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const createMock = createEntry as jest.MockedFunction<typeof createEntry>;
const updateMock = updateEntry as jest.MockedFunction<typeof updateEntry>;

const OPTIONS = {
  tipo: ['Transporte', 'Casa'],
  que: ['Gasolina', 'Luz', 'Mercadona'],
  plataforma_pago: ['BBVA'],
  quien: ['Yo'],
  comercio: ['Repsol'],
  tags: ['GSX', 'Viaje'],
  dato_unidad: ['km', 'kWh'],
  hints: {
    tipoAccion: {},
    byQue: {
      gasolina: {
        tipo: 'Transporte',
        plataforma_pago: 'BBVA',
        dato_unidad: 'km',
      },
      luz: { tipo: 'Casa', plataforma_pago: 'BBVA', dato_unidad: 'kWh' },
      mercadona: { tipo: 'Casa', plataforma_pago: 'BBVA', dato_unidad: null },
    },
  },
};

function respondWith(body: unknown) {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => body,
  })) as never;
}

const scrollIntoView = jest.fn();

beforeEach(() => {
  createMock.mockReset();
  updateMock.mockReset();
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
  respondWith(OPTIONS);
});

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

function stubTouchScreen() {
  window.matchMedia = jest.fn((query: string) => ({
    matches: query === '(pointer: coarse)',
  })) as unknown as typeof window.matchMedia;
}

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'e-1',
    fecha: '2026-12-06T13:32:00.000Z',
    tipo: 'Casa',
    accion: 'Gasto',
    que: 'Mercadona',
    plataforma_pago: 'BBVA',
    cantidad: 40,
    detalle1: '',
    detalle2: '',
    quien: 'Yo',
    tags: [],
    dato_valor: null,
    dato_unidad: null,
    ...overrides,
  } as Entry;
}

const valueInput = () => screen.queryByLabelText('Dato') as HTMLInputElement;
const unitInput = () => screen.queryByLabelText('Unidad') as HTMLInputElement;

async function settle() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

/** Renders and lets the options request settle. */
async function renderForm(ui: ReactElement) {
  render(ui);
  await settle();
}

function choose(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

/** Fills the required fields of a new entry. */
function fillNewEntry(que = 'Gasolina') {
  fireEvent.change(screen.getByLabelText('Cantidad'), {
    target: { value: '30' },
  });
  fireEvent.click(screen.getByRole('radio', { name: 'Gasto' }));
  choose('Seleccionar qué...', que);
  choose('Seleccionar categoría...', 'Transporte');
  choose('Seleccionar plataforma...', 'BBVA');
}

async function create() {
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(createMock).toHaveBeenCalled());
  return createMock.mock.calls[0][0];
}

async function update() {
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  await waitFor(() => expect(updateMock).toHaveBeenCalled());
  return updateMock.mock.calls[0][1];
}

describe('FinanceForm merchant field', () => {
  it('labels detalle2 "Comercio", not "Nota 2"', async () => {
    await renderForm(<FinanceForm />);
    expect(screen.getByText('Comercio')).toBeInTheDocument();
    expect(screen.queryByText('Nota 2')).not.toBeInTheDocument();
    expect(screen.getByText('Nota')).toBeInTheDocument();
  });

  it('saves the merchant as detalle2', async () => {
    await renderForm(<FinanceForm entry={entry()} />);
    choose('Seleccionar comercio...', 'Repsol');
    const saved = await update();
    expect(saved.detalle2).toBe('Repsol');
  });

  it('blocks the save of a merchant over 255 characters', async () => {
    await renderForm(<FinanceForm entry={entry()} />);
    choose('Seleccionar comercio...', 'm'.repeat(256));
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(
      await screen.findByText(
        'El comercio no puede superar los 255 caracteres',
      ),
    ).toBeInTheDocument();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('saves a merchant of exactly 255 characters', async () => {
    await renderForm(<FinanceForm entry={entry()} />);
    choose('Seleccionar comercio...', 'm'.repeat(255));
    const saved = await update();
    expect(saved.detalle2).toBe('m'.repeat(255));
  });
});

describe('FinanceForm lists', () => {
  it('keeps the typed text as the first choice for Qué and Comercio only', async () => {
    await renderForm(
      <FinanceForm entry={entry({ dato_valor: '172', dato_unidad: 'km' })} />,
    );
    const lists = [
      'Seleccionar qué...',
      'Seleccionar categoría...',
      'Seleccionar plataforma...',
      'Seleccionar quién pagó...',
      'Seleccionar comercio...',
      'Unidad',
    ];
    expect(
      lists.filter(
        (name) => screen.getByLabelText(name).dataset.preferTyped === 'true',
      ),
    ).toEqual(['Seleccionar qué...', 'Seleccionar comercio...']);
  });
});

describe('FinanceForm missing field', () => {
  it.each([
    'Seleccionar qué...',
    'Seleccionar categoría...',
    'Seleccionar plataforma...',
    'Seleccionar quién pagó...',
  ])(
    'moves the cursor to the first field that is missing: %s',
    async (name) => {
      await renderForm(<FinanceForm />);
      fillNewEntry();
      choose(name, '');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await waitFor(() => expect(screen.getByLabelText(name)).toHaveFocus());
      expect(createMock).not.toHaveBeenCalled();
    },
  );

  it('moves the cursor there in a form filled by the AI too', async () => {
    await renderForm(
      <FinanceForm
        parsedData={{
          cantidad: 12,
          accion: 'Gasto',
          que: 'Mercadona',
          plataforma_pago: 'BBVA',
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Seleccionar categoría...')).toHaveFocus(),
    );
  });

  it('moves the cursor to the unit when a value has none', async () => {
    await renderForm(
      <FinanceForm entry={entry({ dato_valor: '172', dato_unidad: 'km' })} />,
    );
    choose('Unidad', '');
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(unitInput()).toHaveFocus());
    expect(unitInput()).toBeInvalid();

    // Without a value no unit is missing.
    fireEvent.change(valueInput(), { target: { value: '' } });
    await waitFor(() => expect(unitInput()).toBeValid());
  });

  it('moves the cursor to a merchant that is too long', async () => {
    await renderForm(<FinanceForm entry={entry()} />);
    choose('Seleccionar comercio...', 'm'.repeat(256));
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Seleccionar comercio...')).toHaveFocus(),
    );
  });
});

describe('FinanceForm amount', () => {
  const amount = () => screen.getByLabelText<HTMLInputElement>('Cantidad');

  it('reads 1.234,56 the Spanish way', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry();
    fireEvent.change(amount(), { target: { value: '1.234,56 €' } });
    expect(amount()).toHaveValue('1.234,56');
    expect((await create()).cantidad).toBe(1234.56);
  });

  it('says at the field that it cannot read the amount, and stores nothing', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry();
    fireEvent.change(amount(), { target: { value: '1.34,56' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText('Número no válido. Escríbelo así: 1.234,56'),
    ).toBeInTheDocument();
    expect(amount()).toHaveFocus();
    expect(createMock).not.toHaveBeenCalled();

    fireEvent.change(amount(), { target: { value: '1.345,6' } });
    expect((await create()).cantidad).toBe(1345.6);
  });

  it('still asks for an amount when there is none', async () => {
    await renderForm(<FinanceForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText('La cantidad debe ser mayor a 0'),
    ).toBeInTheDocument();
  });

  it('shows the amount of the AI with a comma', async () => {
    await renderForm(<FinanceForm parsedData={{ cantidad: 1234.5 }} />);
    expect(amount()).toHaveValue('1234,5');
  });
});

describe('FinanceForm date', () => {
  it('stores nothing when the time was typed over the year', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry();
    choose('Fecha', '0930-12-24');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('El año no es válido')).toBeInTheDocument();
    expect(screen.getByLabelText('Fecha')).toHaveFocus();
    expect(createMock).not.toHaveBeenCalled();

    choose('Fecha', '2026-12-24');
    expect((await create()).fecha).toMatch(/^2026-12-2/);
  });
});

describe('FinanceForm sign-in', () => {
  afterEach(() => {
    mockSession = SIGNED_IN;
  });

  it('saves before the app knows who is signed in', async () => {
    mockSession = { status: 'loading' };
    await renderForm(<FinanceForm />);
    fillNewEntry();
    expect(await create()).toMatchObject({ que: 'Gasolina' });
  });

  it('asks a person who is not signed in to sign in again', async () => {
    mockSession = { status: 'unauthenticated', data: null };
    await renderForm(<FinanceForm />);
    fillNewEntry();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText(/^Tu sesión ha caducado/),
    ).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });
});

describe('FinanceForm start', () => {
  const amount = () => screen.getByLabelText<HTMLInputElement>('Cantidad');

  it('starts a new entry with the cursor in Cantidad', async () => {
    await renderForm(<FinanceForm />);
    expect(amount()).toHaveFocus();
  });

  it('starts an edit in Cantidad, with its text selected', async () => {
    await renderForm(<FinanceForm entry={entry()} />);
    expect(amount()).toHaveFocus();
    expect([amount().selectionStart, amount().selectionEnd]).toEqual([0, 2]);
  });

  it('starts a form filled by the AI in Cantidad too', async () => {
    await renderForm(<FinanceForm parsedData={{ cantidad: 12 }} />);
    expect(amount()).toHaveFocus();
    expect([amount().selectionStart, amount().selectionEnd]).toEqual([0, 2]);
  });

  it('leaves the cursor alone on a touch screen', async () => {
    stubTouchScreen();
    await renderForm(<FinanceForm entry={entry()} />);
    expect(document.body).toHaveFocus();
  });
});

describe('FinanceForm Tab order', () => {
  it('makes the type one Tab stop that the arrows change', async () => {
    await renderForm(<FinanceForm />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);
    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(radios[1]).toHaveFocus();
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, 0, -1]);
  });

  it('starts the type on the saved one', async () => {
    await renderForm(<FinanceForm entry={entry({ accion: 'Inversión' })} />);
    expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual(
      [-1, -1, 0],
    );
  });

  it('keeps a Tab stop when the stored type is unknown', async () => {
    await renderForm(<FinanceForm entry={entry({ accion: 'Otro' })} />);
    expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual(
      [0, -1, -1],
    );
  });

  it('moves the cursor to "Gasto" when the type is missing', async () => {
    await renderForm(<FinanceForm />);
    fireEvent.change(screen.getByLabelText('Cantidad'), {
      target: { value: '30' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Gasto' })).toHaveFocus(),
    );
  });

  it('puts Quién before Fecha for Tab', async () => {
    await renderForm(<FinanceForm />);
    const quien = screen.getByLabelText('Seleccionar quién pagó...');
    const position = quien.compareDocumentPosition(
      screen.getByLabelText('Fecha'),
    );
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('FinanceForm cursor around the dato', () => {
  it('goes to the new field after "Añadir dato"', async () => {
    await renderForm(<FinanceForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    expect(valueInput()).toHaveFocus(); // at once: the next key belongs to it
  });

  it('stays out of the new field on a touch screen', async () => {
    stubTouchScreen();
    await renderForm(<FinanceForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    await settle();
    expect(valueInput()).not.toHaveFocus();
  });

  it('stays in the Qué when its hint opens the dato', async () => {
    await renderForm(<FinanceForm />);
    const que = screen.getByLabelText('Seleccionar qué...');
    que.focus();
    choose('Seleccionar qué...', 'Gasolina');
    await waitFor(() => expect(valueInput()).not.toBeNull());
    await settle();
    expect(que).toHaveFocus();
  });

  it('reaches "Añadir dato" and "Quitar dato" with Tab in Safari', async () => {
    await renderForm(<FinanceForm />);
    const add = screen.getByRole('button', { name: 'Añadir dato' });
    expect(add).toHaveAttribute('tabindex', '0');
    fireEvent.click(add);
    expect(screen.getByRole('button', { name: 'Quitar dato' })).toHaveAttribute(
      'tabindex',
      '0',
    );
  });

  it('goes to "Añadir dato" after "Quitar dato"', async () => {
    await renderForm(
      <FinanceForm entry={entry({ dato_valor: '172', dato_unidad: 'km' })} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Quitar dato' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Añadir dato' })).toHaveFocus(),
    );
  });
});

describe('FinanceForm save button', () => {
  it('stays off after a save, until the next page is there', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry();
    await create();
    // The save has ended, but the old page is still on screen.
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  });

  it.each([
    ['Guardar', undefined],
    ['Actualizar', entry()],
  ])('shows the keys that save, outside its name: %s', async (name, saved) => {
    await renderForm(<FinanceForm entry={saved} />);
    const button = screen.getByRole('button', { name });
    expect(button.lastElementChild).toHaveTextContent(/^(⌘|Ctrl )↵$/);
  });

  it('hides the keys while it saves', async () => {
    let finish = () => {};
    updateMock.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await renderForm(<FinanceForm entry={entry()} />);
    await update();
    const button = screen.getByRole('button', { name: 'Actualizar' });
    expect(button).toHaveTextContent(/^Actualizar$/);
    await act(async () => finish());
  });

  it('is on again when the save failed', async () => {
    createMock.mockRejectedValueOnce(new Error('offline'));
    await renderForm(<FinanceForm />);
    fillNewEntry();
    await create();
    expect(
      await screen.findByText(/No se ha podido guardar/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled(),
    );
  });

  describe('when the save failed', () => {
    /** Presses the button with the cursor on `start`, and lets the save fail. */
    async function failFrom(start: HTMLElement) {
      let fail = () => {};
      updateMock.mockReturnValueOnce(
        new Promise<void>((_, reject) => {
          fail = () => reject(new Error('offline'));
        }),
      );
      const button = screen.getByRole('button', { name: 'Actualizar' });
      act(() => start.focus());
      fireEvent.click(button);
      await waitFor(() => expect(button).toBeDisabled());
      // A browser drops the cursor from a button that turns off. jsdom keeps it.
      if (start === button) act(() => button.blur());
      await act(async () => fail());
      expect(button).toBeEnabled();
    }

    it('gives the cursor back to the button', async () => {
      await renderForm(<FinanceForm entry={entry()} />);
      const button = screen.getByRole('button', { name: 'Actualizar' });
      await failFrom(button);
      expect(button).toHaveFocus();
    });

    it('leaves the cursor in the field it was in', async () => {
      await renderForm(<FinanceForm entry={entry()} />);
      const amount = screen.getByLabelText('Cantidad');
      await failFrom(amount);
      expect(amount).toHaveFocus();
    });

    it('brings the message into view, also the second time', async () => {
      await renderForm(<FinanceForm entry={entry()} />);
      const amount = screen.getByLabelText('Cantidad');
      for (let round = 1; round <= 2; round++) {
        scrollIntoView.mockClear();
        await failFrom(amount);
        await waitFor(() =>
          expect(scrollIntoView.mock.contexts.at(-1)).toBe(
            screen.getByText(/No se ha podido guardar/),
          ),
        );
      }
    });
  });
});

describe('FinanceForm tags', () => {
  it('shows the stored tags and saves them back', async () => {
    await renderForm(<FinanceForm entry={entry({ tags: ['GSX'] })} />);
    expect(screen.getByText('GSX')).toBeInTheDocument();
    const saved = await update();
    expect(saved.tags).toEqual(['GSX']);
  });

  it('saves an empty list for a new entry without tags', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry('Mercadona');
    const saved = await create();
    expect(saved.tags).toEqual([]);
  });
});

describe('FinanceForm dato', () => {
  it('shows no dato inputs on an ordinary new entry', async () => {
    await renderForm(<FinanceForm />);
    expect(valueInput()).toBeNull();
    expect(unitInput()).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Añadir dato' }),
    ).toBeInTheDocument();
  });

  it('reveals the dato with the unit the Qué was last saved with', async () => {
    await renderForm(<FinanceForm />);
    choose('Seleccionar qué...', 'Gasolina');
    await waitFor(() => expect(unitInput()).not.toBeNull());
    expect(unitInput().value).toBe('km');
    expect(valueInput().value).toBe('');
  });

  it('saves a typed value with the unit', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry('Gasolina');
    await waitFor(() => expect(valueInput()).not.toBeNull());
    fireEvent.change(valueInput(), { target: { value: '172' } });
    const saved = await create();
    expect(saved).toMatchObject({ dato_valor: 172, dato_unidad: 'km' });
  });

  it('sends both dato fields as null when the dato is hidden', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry('Mercadona');
    const saved = await create();
    expect(saved).toHaveProperty('dato_valor', null);
    expect(saved).toHaveProperty('dato_unidad', null);
  });

  it('sends null when the hint revealed the dato but no value was typed', async () => {
    await renderForm(<FinanceForm />);
    fillNewEntry('Gasolina');
    await waitFor(() => expect(unitInput()).not.toBeNull());
    const saved = await create();
    expect(saved).toHaveProperty('dato_valor', null);
    expect(saved).toHaveProperty('dato_unidad', null);
  });

  it('opens on a tap of "Añadir dato"', async () => {
    await renderForm(<FinanceForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    expect(valueInput()).not.toBeNull();
    expect(unitInput()).not.toBeNull();
  });

  it('clears both parts when hidden again', async () => {
    await renderForm(
      <FinanceForm entry={entry({ dato_valor: '172', dato_unidad: 'km' })} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Quitar dato' }));
    expect(valueInput()).toBeNull();
    const saved = await update();
    expect(saved).toHaveProperty('dato_valor', null);
    expect(saved).toHaveProperty('dato_unidad', null);
  });

  describe('editing an entry with a dato', () => {
    it('fills the value from the stored number with a comma decimal', async () => {
      await renderForm(
        <FinanceForm
          entry={entry({ dato_valor: '365.573', dato_unidad: 'kWh' })}
        />,
      );
      expect(valueInput().value).toBe('365,573');
      expect(unitInput().value).toBe('kWh');
    });

    it('never groups thousands in the value it fills', async () => {
      await renderForm(
        <FinanceForm entry={entry({ dato_valor: 12345, dato_unidad: 'km' })} />,
      );
      expect(valueInput().value).toBe('12345');
    });

    it('saves the unchanged dato back as it was', async () => {
      await renderForm(
        <FinanceForm
          entry={entry({ dato_valor: '365.573', dato_unidad: 'kWh' })}
        />,
      );
      const saved = await update();
      expect(saved).toMatchObject({ dato_valor: 365.573, dato_unidad: 'kWh' });
    });
  });

  it('always sends both dato fields in an edit', async () => {
    await renderForm(<FinanceForm entry={entry()} />);
    const saved = await update();
    expect(saved).toHaveProperty('dato_valor', null);
    expect(saved).toHaveProperty('dato_unidad', null);
    expect(saved).toHaveProperty('tags', []);
  });

  it('shows how the value was read', async () => {
    await renderForm(<FinanceForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    fireEvent.change(valueInput(), { target: { value: '1.047' } });
    choose('Unidad', 'kWh');
    expect(screen.getByText('= 1,047 kWh')).toBeInTheDocument();
  });

  it('blocks the save of a value that is not a number', async () => {
    await renderForm(
      <FinanceForm entry={entry({ dato_valor: '172', dato_unidad: 'km' })} />,
    );
    fireEvent.change(valueInput(), { target: { value: '1.047,5' } });
    expect(screen.getByText('Número no válido')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() =>
      expect(valueInput()).toHaveAttribute('aria-invalid', 'true'),
    );
    expect(updateMock).not.toHaveBeenCalled();
    expect(screen.getAllByText('Número no válido')).toHaveLength(1);
  });

  it('blocks the save of a unit over the limit with its message', async () => {
    await renderForm(
      <FinanceForm entry={entry({ dato_valor: '172', dato_unidad: 'km' })} />,
    );
    choose('Unidad', 'u'.repeat(33));
    expect(screen.getByText('Unidad demasiado larga')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() =>
      expect(valueInput()).toHaveAttribute('aria-invalid', 'true'),
    );
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('blocks the save of a value without a unit', async () => {
    await renderForm(
      <FinanceForm entry={entry({ dato_valor: '172', dato_unidad: 'km' })} />,
    );
    choose('Unidad', '');
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(await screen.findByText('Falta la unidad')).toBeInTheDocument();
    expect(updateMock).not.toHaveBeenCalled();
  });

  describe('changing the Qué', () => {
    it('follows the new hint while no value is typed', async () => {
      await renderForm(<FinanceForm />);
      choose('Seleccionar qué...', 'Gasolina');
      await waitFor(() => expect(unitInput()).toHaveValue('km'));
      choose('Seleccionar qué...', 'Luz');
      await waitFor(() => expect(unitInput()).toHaveValue('kWh'));
      choose('Seleccionar qué...', 'Mercadona');
      await waitFor(() => expect(unitInput()).toBeNull());
    });

    it('keeps a typed value and its unit', async () => {
      await renderForm(<FinanceForm />);
      choose('Seleccionar qué...', 'Gasolina');
      await waitFor(() => expect(unitInput()).toHaveValue('km'));
      fireEvent.change(valueInput(), { target: { value: '172' } });
      choose('Seleccionar qué...', 'Luz');
      choose('Seleccionar qué...', 'Mercadona');
      expect(valueInput().value).toBe('172');
      expect(unitInput().value).toBe('km');
    });

    it('keeps a dato the user opened', async () => {
      await renderForm(<FinanceForm />);
      fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
      choose('Seleccionar qué...', 'Luz');
      choose('Seleccionar qué...', 'Mercadona');
      expect(unitInput()).not.toBeNull();
      expect(unitInput().value).toBe('');
    });
  });
});

describe('FinanceForm with older or missing options', () => {
  it('works when the options have no merchants, tags or units', async () => {
    respondWith({
      tipo: ['Casa'],
      que: ['Mercadona'],
      plataforma_pago: ['BBVA'],
      quien: ['Yo'],
      hints: null,
    });
    await renderForm(<FinanceForm entry={entry({ tags: ['GSX'] })} />);
    choose('Seleccionar qué...', 'Gasolina');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    const saved = await update();
    expect(saved.tags).toEqual(['GSX']);
  });

  it('works when the options request fails', async () => {
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as never;
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await renderForm(<FinanceForm entry={entry()} />);
    const saved = await update();
    expect(saved).toHaveProperty('dato_valor', null);
  });
});
