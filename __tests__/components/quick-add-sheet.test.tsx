import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';

import { rememberSave } from '@/components/quick-add/memory';
import { QuickAddSheet } from '@/components/quick-add/quick-add-sheet';
import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
import { useEntriesChanged } from '@/hooks/use-entries-changed';
import { toast } from '@/hooks/use-toast';
import { createEntry } from '@/lib/actions';

const mockRouter = { push: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
const mockSession = jest.fn();
jest.mock('next-auth/react', () => ({ useSession: () => mockSession() }));
jest.mock('@/lib/actions', () => ({ createEntry: jest.fn() }));
jest.mock('@/hooks/use-toast', () => ({ toast: jest.fn() }));
const mockOpenQuickAdd = jest.fn();
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: mockOpenQuickAdd }),
}));

const createMock = createEntry as jest.MockedFunction<typeof createEntry>;
const toastMock = toast as jest.MockedFunction<typeof toast>;
const onClose = jest.fn();
const scrollIntoView = jest.fn();

const OPTIONS = {
  tipo: ['Comida', 'Transporte', 'Ocio'],
  que: ['Mercadona', 'Mercado', 'Gasolina'],
  plataforma_pago: ['Tarjeta'],
  quien: ['Yo'],
  hints: null,
};

const sheet = () => screen.getByRole('dialog', { name: 'Nuevo registro' });
const que = () => screen.getByLabelText('Qué');
const amount = () => screen.getByLabelText(/^Importe/);
/** The big number: "Importe 1.234,56 euros" -> "1.234,56". */
const shownAmount = () =>
  amount()
    .getAttribute('aria-label')
    ?.replace(/^Importe | euros$/g, '');
const row = (name: string) => screen.getByRole('group', { name });
const buttons = (name: string) => within(row(name)).getAllByRole('button');
const category = (name: string) =>
  within(row('Categoría')).getByRole('button', { name });
const payment = (name: string) =>
  within(row('Pago')).getByRole('button', { name });
const stops = (elements: HTMLElement[]) => elements.map((el) => el.tabIndex);

async function renderSheet() {
  render(
    <>
      <QuickAddSheet open onClose={onClose} />
      <KeyboardShortcuts />
    </>,
  );
  await screen.findByRole('button', { name: 'Comida' });
}

/** A mouse click, with the focus that a browser gives to the button. */
function click(button: HTMLElement) {
  fireEvent.pointerDown(button);
  act(() => button.focus());
  fireEvent.click(button, { detail: 1 });
}

function reachWithTab(el: HTMLElement) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' });
  act(() => el.focus());
}

/** Presses a key where the cursor is. True: the key is left to the browser. */
function press(key: string, init: KeyboardEventInit = {}) {
  return fireEvent.keyDown(document.activeElement ?? document.body, {
    key,
    ...init,
  });
}

/** What a browser does with Enter on a button. */
function pressWithEnter() {
  expect(press('Enter')).toBe(true);
  fireEvent.click(document.activeElement as HTMLElement);
}

function fillAmountAndQue() {
  fireEvent.keyDown(sheet(), { key: '7' });
  fireEvent.change(que(), { target: { value: 'Cena' } });
}

function fillAll() {
  fillAmountAndQue();
  click(category('Comida'));
  click(payment('Tarjeta'));
}

/** A page with a button that opens the window. */
function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <QuickAddSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

async function openFromPage() {
  const opener = screen.getByRole('button', { name: 'Abrir' });
  act(() => opener.focus());
  fireEvent.click(opener);
  await screen.findByRole('button', { name: 'Comida' });
  return opener;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSession.mockReturnValue({
    status: 'authenticated',
    data: { user: { id: 'u-1' } },
  });
  localStorage.clear();
  Element.prototype.scrollIntoView = scrollIntoView;
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => OPTIONS,
  })) as never;
});

describe('Enter', () => {
  it('presses the category you reached with Tab', async () => {
    await renderSheet();
    fillAmountAndQue();
    reachWithTab(category('Transporte'));

    expect(press('Enter')).toBe(true);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('counts once when it is held down', async () => {
    await renderSheet();
    fillAmountAndQue();
    reachWithTab(category('Transporte'));

    expect(press('Enter', { repeat: true })).toBe(false);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('still saves after a click on a category', async () => {
    await renderSheet();
    fillAmountAndQue();
    click(category('Transporte'));
    click(payment('Tarjeta'));

    press('Enter');
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: 'Transporte', cantidad: 7 }),
    );
  });

  it('still saves after a click on a number and an arrow that moves nothing', async () => {
    await renderSheet();
    fillAmountAndQue();
    click(category('Comida'));
    click(payment('Tarjeta'));
    click(screen.getByRole('button', { name: '5' }));

    press('ArrowRight');
    expect(press('Enter')).toBe(false);
    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({ cantidad: 75 }),
      ),
    );
  });
});

describe('Tab stops', () => {
  it('has one per row and skips the number keys', async () => {
    await renderSheet();
    fillAmountAndQue();

    expect(stops(buttons('Categoría'))).toEqual([0, -1, -1, -1]);
    expect(stops(buttons('Pago'))).toEqual([0, -1]);
    for (const name of ['7', 'Coma decimal', 'Borrar', 'Borrar qué']) {
      expect(screen.getByRole('button', { name }).tabIndex).toBe(-1);
    }
  });

  it('has a tabindex on each button: Safari skips one without it', async () => {
    const without = () =>
      [...document.querySelectorAll('button:not([tabindex])')].map(
        (button) => button.getAttribute('aria-label') ?? button.textContent,
      );
    await renderSheet();
    click(category('Otra'));
    expect(without()).toEqual([]);

    click(screen.getByRole('button', { name: 'Escribir con IA' }));
    expect(without()).toEqual([]);

    click(screen.getByRole('button', { name: 'Volver' }));
    click(screen.getByRole('button', { name: 'Foto de recibo' }));
    expect(screen.getByLabelText('Sube una foto de un recibo')).toHaveAttribute(
      'tabindex',
      '0',
    );
  });

  it('has none on a box that scrolls, which Firefox would add', async () => {
    await renderSheet();
    act(() => que().focus());

    const boxes = document.querySelectorAll('.rail, .overflow-y-auto');
    expect(boxes).toHaveLength(4);
    for (const box of boxes) expect(box).toHaveAttribute('tabindex', '-1');
  });

  it('puts the one of a row on "Otra" while the options load', async () => {
    const never = new Promise<Response>(() => {});
    global.fetch = jest.fn(async () => await never);
    render(<QuickAddSheet open onClose={onClose} />);

    expect(stops(buttons('Categoría'))).toEqual([0]);
    await act(async () => {});
  });

  it('changes the type with the arrows', async () => {
    await renderSheet();
    const radios = screen.getAllByRole('radio');
    expect(stops(radios)).toEqual([0, -1, -1]);
    reachWithTab(radios[0]);

    press('ArrowRight');
    expect(radios[1]).toHaveFocus();
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(stops(radios)).toEqual([-1, 0, -1]);
  });

  it('moves through a row with the arrows and chooses nothing', async () => {
    await renderSheet();
    reachWithTab(category('Comida'));

    press('ArrowRight');
    expect(category('Transporte')).toHaveFocus();
    expect(category('Transporte')).toHaveAttribute('aria-pressed', 'false');
    // A browser leaves a chip that is only partly on screen where it is.
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(category('Transporte'));
    press('ArrowLeft');
    press('ArrowLeft');
    expect(category('Otra')).toHaveFocus();
  });

  it('keeps the cursor on the chosen category, at the front', async () => {
    await renderSheet();
    reachWithTab(category('Comida'));
    press('ArrowRight');
    let firstWhenScrolled: string | null = null;
    scrollIntoView.mockImplementation(() => {
      firstWhenScrolled = buttons('Categoría')[0].textContent;
    });

    pressWithEnter();
    expect(buttons('Categoría')[0]).toBe(category('Transporte'));
    expect(category('Transporte')).toHaveFocus();
    expect(stops(buttons('Categoría'))).toEqual([0, -1, -1, -1]);
    expect(firstWhenScrolled).toContain('Transporte');
  });

  it('does not scroll the row after a click', async () => {
    await renderSheet();
    click(category('Ocio'));

    expect(category('Ocio')).toHaveAttribute('aria-pressed', 'true');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('"Otra"', () => {
  const nameField = () => screen.getByLabelText('Añadir categoría');

  it('saves a new category name with Cmd+Enter in one go', async () => {
    await renderSheet();
    fillAmountAndQue();
    click(payment('Tarjeta'));
    click(category('Otra'));
    fireEvent.change(nameField(), { target: { value: 'Regalos' } });

    press('Enter', { metaKey: true });
    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({ tipo: 'Regalos' }),
      ),
    );
  });

  it.each([
    ['categoría', category, 'tipo'],
    ['pago', payment, 'plataforma_pago'],
  ])('saves a typed name without "Usar" too: %s', async (name, inRow, key) => {
    await renderSheet();
    fillAll();
    click(inRow('Otra'));
    fireEvent.change(screen.getByLabelText(`Añadir ${name}`), {
      target: { value: 'Regalos ' },
    });

    click(screen.getByRole('button', { name: /^Guardar gasto/ }));
    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({ [key]: 'Regalos' }),
      ),
    );
  });

  it('counts as a category as soon as a name is typed', async () => {
    await renderSheet();
    fillAmountAndQue();
    click(payment('Tarjeta'));
    click(category('Otra'));
    const button = () => screen.getByRole('button', { name: /^(Falta|Guard)/ });
    expect(button()).toHaveTextContent('Falta: categoría');
    fireEvent.change(nameField(), { target: { value: 'Regalos' } });
    expect(button()).toHaveTextContent(/^Guardar gasto/);

    press('Escape');
    expect(button()).toHaveTextContent('Falta: categoría');
  });

  it.each([
    ['Enter', () => press('Enter')],
    ['Usar', () => click(screen.getByRole('button', { name: 'Usar' }))],
  ])('puts the cursor on the new category after %s', async (_, close) => {
    await renderSheet();
    click(category('Otra'));
    fireEvent.change(nameField(), { target: { value: 'Regalos' } });

    close();
    expect(category('Regalos')).toHaveFocus();
  });

  it('puts the cursor on the chosen category after an empty name', async () => {
    await renderSheet();
    click(category('Ocio'));
    click(category('Otra'));

    press('Enter');
    expect(category('Ocio')).toHaveFocus();
  });

  it('keeps the name when the field of the other row opens', async () => {
    await renderSheet();
    click(payment('Otra'));
    fireEvent.change(screen.getByLabelText('Añadir pago'), {
      target: { value: 'Bizum' },
    });
    click(category('Otra'));

    expect(nameField()).toHaveFocus();
    expect(nameField()).toHaveValue('');
    expect(payment('Bizum')).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['categoría', category],
    ['pago', payment],
  ])('closes with Esc before the window does: %s', async (name, inRow) => {
    await renderSheet();
    fillAmountAndQue();
    click(inRow('Otra'));
    const field = () => screen.getByLabelText(`Añadir ${name}`);
    fireEvent.change(field(), { target: { value: 'Rega' } });

    press('Escape');
    expect(onClose).not.toHaveBeenCalled();
    expect(inRow('Otra')).toHaveFocus();
    expect(shownAmount()).toBe('7');
    expect(que()).toHaveValue('Cena');

    pressWithEnter();
    expect(field()).toHaveValue('');
    reachWithTab(screen.getByRole('button', { name: 'Usar' }));
    press('Escape');
    expect(inRow('Otra')).toHaveFocus();
    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with Esc from Qué too, and leaves the cursor there', async () => {
    await renderSheet();
    click(category('Otra'));
    act(() => que().focus());
    fireEvent.change(que(), { target: { value: 'Cena' } });

    press('Escape');
    expect(onClose).not.toHaveBeenCalled();
    expect(category('Otra')).toBeInTheDocument();
    expect(que()).toHaveFocus();
  });

  it('does not hold back Esc in "Escribir con IA"', async () => {
    await renderSheet();
    click(category('Otra'));
    click(screen.getByRole('button', { name: 'Escribir con IA' }));

    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('The suggestions under Qué', () => {
  const list = () => screen.queryByRole('listbox', { name: 'Sugerencias' });
  const highlighted = () =>
    screen
      .queryAllByRole('option')
      .find((option) => option.getAttribute('aria-selected') === 'true');

  async function typeQue(value: string) {
    await renderSheet();
    act(() => que().focus());
    fireEvent.change(que(), { target: { value } });
  }

  it('takes one with the arrows and stays in Qué', async () => {
    await typeQue('merc');
    expect(list()).toBeInTheDocument();
    expect(highlighted()).toBeUndefined();
    expect(que()).not.toHaveAttribute('aria-activedescendant');

    press('ArrowDown');
    expect(highlighted()).toHaveTextContent('Mercadona');
    expect(que()).toHaveAttribute('aria-activedescendant', highlighted()?.id);
    expect(scrollIntoView.mock.contexts).toEqual([highlighted()]);

    expect(press('Enter')).toBe(false);
    expect(que()).toHaveValue('Mercadona');
    expect(que()).toHaveFocus();
    expect(list()).toBeNull();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('wraps round at both ends', async () => {
    await typeQue('merc');
    press('ArrowUp');
    expect(highlighted()).toHaveTextContent('Mercado');
    press('ArrowDown');
    expect(highlighted()).toHaveTextContent('Mercadona');
  });

  it('are not Tab stops', async () => {
    await typeQue('merc');
    const options = within(
      screen.getByRole('listbox', { name: 'Sugerencias' }),
    ).getAllByRole('option');
    expect(stops(options)).toEqual([-1, -1]);
  });

  it('saves the highlighted one with Cmd+Enter', async () => {
    await typeQue('merc');
    fireEvent.keyDown(sheet(), { key: '7' });
    click(category('Comida'));
    click(payment('Tarjeta'));
    act(() => que().focus());

    press('ArrowDown');
    press('Enter', { metaKey: true });
    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({ que: 'Mercadona' }),
      ),
    );
  });

  it('closes with Esc before the window does', async () => {
    await typeQue('merc');

    press('Escape');
    expect(list()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets Esc close the window when nothing is suggested', async () => {
    await typeQue('Cena');

    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens again with the arrow or by typing', async () => {
    await typeQue('merc');
    press('ArrowDown');
    press('ArrowDown');
    press('Escape');

    press('ArrowDown');
    expect(highlighted()).toHaveTextContent('Mercadona');
    press('Escape');
    fireEvent.change(que(), { target: { value: 'merca' } });
    expect(list()).toBeInTheDocument();
    expect(highlighted()).toBeUndefined();
  });

  it('takes a clicked one and leaves Qué', async () => {
    await typeQue('gas');
    // Radix sees another target than in a browser when jsdom blurs a field.
    const blur = jest.spyOn(que(), 'blur');
    fireEvent.click(screen.getByRole('option', { name: 'Gasolina' }), {
      detail: 1,
    });

    expect(que()).toHaveValue('Gasolina');
    expect(blur).toHaveBeenCalledTimes(1);
  });
});

describe('The note', () => {
  const noteButton = () => screen.getByRole('button', { name: 'Añadir nota' });

  it('has the cursor as soon as it opens, and the button when it closes', async () => {
    await renderSheet();
    press('4');
    reachWithTab(noteButton());
    pressWithEnter();
    expect(screen.getByLabelText('Nota')).toHaveFocus();
    // True: it is typed into the note, not into the amount.
    expect(press('2')).toBe(true);
    expect(shownAmount()).toBe('4');

    reachWithTab(noteButton());
    pressWithEnter();
    expect(screen.queryByLabelText('Nota')).toBeNull();
    expect(noteButton()).toHaveFocus();
  });
});

describe('The lists of choices', () => {
  const LISTS = {
    ...OPTIONS,
    plataforma_pago: ['Tarjeta', 'Efectivo'],
    hints: {
      tipoAccion: { Comida: 'Gasto', Transporte: 'Gasto' },
      byQue: { gasolina: { tipo: 'Transporte', plataforma_pago: 'Efectivo' } },
    },
  };
  /** Holds the next lists back until the test lets them go. */
  const holdLists = () => {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    (global.fetch as jest.Mock).mockReturnValueOnce(promise);
    return {
      arrive: async (lists: object = LISTS) => {
        await act(async () => resolve({ ok: true, json: async () => lists }));
      },
      fail: async () => {
        await act(async () => resolve({ ok: false }));
      },
    };
  };
  const renderWithoutLists = () => {
    const lists = holdLists();
    render(
      <>
        <QuickAddSheet open onClose={onClose} />
        <KeyboardShortcuts />
      </>,
    );
    return lists;
  };
  const typeAmountAndQue = (name: string) => {
    press('7');
    fireEvent.change(que(), { target: { value: name } });
  };
  /** The last record on this device: Comida, paid with Tarjeta. */
  const saveBefore = () => {
    rememberSave({
      accion: 'Gasto',
      que: 'Cena',
      tipo: 'Comida',
      plataforma_pago: 'Tarjeta',
      quien: 'Yo',
    });
  };
  const chosen = (name: string) =>
    within(row(name)).queryByRole('button', { pressed: true })?.textContent;
  const saved = () =>
    createMock.mock.calls.map(([entry]) => [
      entry.que,
      entry.tipo,
      entry.plataforma_pago,
    ]);

  it('give a known Qué its choices when they arrive after it was typed', async () => {
    saveBefore();
    const lists = renderWithoutLists();
    typeAmountAndQue('Gasolina');
    await lists.arrive();
    expect(chosen('Categoría')).toBe('Transporte');
    expect(chosen('Pago')).toBe('Efectivo');
  });

  it('leave alone what was picked by hand', async () => {
    saveBefore();
    const lists = renderWithoutLists();
    typeAmountAndQue('Gasolina');
    click(category('Otra'));
    fireEvent.change(screen.getByLabelText('Añadir categoría'), {
      target: { value: 'Ocio' },
    });
    press('Enter');
    await lists.arrive();
    expect(chosen('Categoría')).toBe('Ocio');
    expect(chosen('Pago')).toBe('Efectivo');
  });

  it('stay in use after a save until the new ones are there', async () => {
    const first = holdLists();
    render(<Page />);
    act(() => screen.getByRole('button', { name: 'Abrir' }).click());
    await first.arrive();
    fillAll();
    press('Enter');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const second = holdLists();
    await openFromPage();
    typeAmountAndQue('Gasolina');
    expect(chosen('Categoría')).toBe('Transporte');
    await second.arrive({ ...LISTS, tipo: [...LISTS.tipo, 'Mascotas'] });
    expect(category('Mascotas')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('leave alone what was clicked when they come again after a save', async () => {
    const first = holdLists();
    render(<Page />);
    act(() => screen.getByRole('button', { name: 'Abrir' }).click());
    await first.arrive();
    fillAll();
    press('Enter');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const second = holdLists();
    await openFromPage();
    typeAmountAndQue('Gasolina');
    click(category('Comida'));
    click(payment('Tarjeta'));
    await second.arrive();
    expect(chosen('Categoría')).toBe('Comida');
    expect(chosen('Pago')).toBe('Tarjeta');
  });

  it.each([
    ['answer with an error', async () => await Promise.resolve({ ok: false })],
    ['do not answer', async () => await Promise.reject(new Error('offline'))],
  ])('stay when the new ones %s', async (_, load) => {
    const first = holdLists();
    render(<Page />);
    act(() => screen.getByRole('button', { name: 'Abrir' }).click());
    await first.arrive();
    fillAll();
    press('Enter');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    (global.fetch as jest.Mock).mockImplementationOnce(load);
    await openFromPage();
    await act(async () => {});
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(category('Transporte')).toBeInTheDocument();
    expect(payment('Efectivo')).toBeInTheDocument();
  });

  it('do not bring back a category that does not fit the new type', async () => {
    const first = holdLists();
    render(<Page />);
    act(() => screen.getByRole('button', { name: 'Abrir' }).click());
    await first.arrive();
    fillAll();
    press('Enter');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const second = holdLists();
    await openFromPage();
    typeAmountAndQue('Gasolina');
    click(screen.getByRole('radio', { name: 'Ingreso' }));
    await second.arrive();
    expect(chosen('Categoría')).toBeUndefined();
  });

  it('hold up a save until they are there', async () => {
    saveBefore();
    const lists = renderWithoutLists();
    typeAmountAndQue('Gasolina');
    press('Enter', { metaKey: true });
    await act(async () => {});
    expect(createMock).not.toHaveBeenCalled();

    await lists.arrive();
    expect(saved()).toEqual([['Gasolina', 'Transporte', 'Efectivo']]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('do not stop a save when they cannot be loaded', async () => {
    saveBefore();
    const lists = renderWithoutLists();
    typeAmountAndQue('Gasolina');
    press('Enter', { metaKey: true });
    await lists.fail();
    expect(saved()).toEqual([['Gasolina', 'Comida', 'Tarjeta']]);
  });

  it('can bring what is still missing, also when nothing was saved before', async () => {
    const lists = renderWithoutLists();
    typeAmountAndQue('Gasolina');
    press('Enter', { metaKey: true });
    await lists.arrive();
    expect(saved()).toEqual([['Gasolina', 'Transporte', 'Efectivo']]);
  });

  it('show what is still missing when they do not know the Qué', async () => {
    const lists = renderWithoutLists();
    typeAmountAndQue('Pan');
    press('Enter', { metaKey: true });
    await lists.arrive();
    expect(createMock).not.toHaveBeenCalled();
    expect(category('Comida')).toHaveFocus();
    expect(screen.getByRole('button', { name: /^Falta/ })).toBeEnabled();
  });

  it('put the cursor on the payment when only that is still missing', async () => {
    const lists = renderWithoutLists();
    typeAmountAndQue('Pan');
    click(category('Otra'));
    fireEvent.change(screen.getByLabelText('Añadir categoría'), {
      target: { value: 'Ocio' },
    });
    press('Enter', { metaKey: true });
    await lists.arrive();
    expect(createMock).not.toHaveBeenCalled();
    expect(payment('Tarjeta')).toHaveFocus();
  });

  it('can say that an expense is shared: your half is stored', async () => {
    const lists = renderWithoutLists();
    typeAmountAndQue('Luz');
    press('Enter', { metaKey: true });
    await lists.arrive({
      ...LISTS,
      hints: {
        ...LISTS.hints,
        byQue: { luz: { tipo: 'Casa', plataforma_pago: 'Joyntlanda' } },
      },
    });
    expect(saved()).toEqual([['Luz', 'Casa', 'Joyntlanda']]);
    expect(createMock.mock.calls[0][0].cantidad).toBe(3.5);
  });

  it('bring the choices of a record that is gone from the screen too', async () => {
    const lists = renderWithoutLists();
    for (const name of ['Gasolina', 'Pan']) {
      typeAmountAndQue(name);
      press('Enter', { metaKey: true });
      await act(async () => {});
      press('n');
    }
    press('4');
    await lists.arrive();
    expect(saved()).toEqual([['Gasolina', 'Transporte', 'Efectivo']]);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringMatching(/^No se ha guardado: Pan · 7,00/),
      }),
    );
    expect(shownAmount()).toBe('4');
  });
});

describe('A missing field', () => {
  const missingButton = () => screen.getByRole('button', { name: /^Falta/ });

  it('gets the cursor, and what gets it is scrolled into view', async () => {
    await renderSheet();
    click(missingButton());
    expect(amount()).toHaveFocus();

    press('7');
    click(missingButton());
    expect(que()).toHaveFocus();

    fireEvent.change(que(), { target: { value: 'Cena' } });
    click(missingButton());
    expect(category('Comida')).toHaveFocus();
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(category('Comida'));

    click(category('Ocio'));
    click(missingButton());
    expect(payment('Tarjeta')).toHaveFocus();
  });

  it.each([
    ['Enter', { key: 'Enter' }],
    ['Cmd+Enter', { key: 'Enter', metaKey: true }],
  ])('is chosen by the Enter after %s in Qué', async (_, init) => {
    await renderSheet();
    fillAmountAndQue();
    reachWithTab(que());

    press(init.key, init);
    await waitFor(() => expect(category('Comida')).toHaveFocus());
    pressWithEnter();
    expect(category('Comida')).toHaveAttribute('aria-pressed', 'true');

    // The next Enter saves again: it goes to what is still missing.
    expect(press('Enter')).toBe(false);
    expect(payment('Tarjeta')).toHaveFocus();
  });

  it('is not chosen by Enter after a click on "Falta"', async () => {
    await renderSheet();
    fillAmountAndQue();
    click(missingButton());

    expect(press('Enter')).toBe(false);
    expect(category('Comida')).toHaveAttribute('aria-pressed', 'false');
  });

  it('forgets the key after a click on the category', async () => {
    await renderSheet();
    fillAmountAndQue();
    fireEvent.pointerDown(que());
    act(() => que().focus());
    press('Enter');

    click(category('Comida'));
    expect(press('Enter')).toBe(false);
    expect(payment('Tarjeta')).toHaveFocus();
  });
});

describe('The amount', () => {
  const type = (keys: string) => {
    for (const key of keys) press(key);
  };

  it.each([
    ['12,5', '12,5', 12.5],
    ['12.5', '12,5', 12.5],
    ['1.234,56', '1.234,56', 1234.56],
    ['1.234', '1.234', 1234],
    ['12.500', '12.500', 12500],
    ['1.234.567', '1.234.567', 1234567],
    ['0.123', '0,12', 0.12],
    ['1,234', '1,23', 1.23],
  ])(
    '%s is %s on screen and %d in the record',
    async (keys, text, cantidad) => {
      await renderSheet();
      type(keys);
      expect(shownAmount()).toBe(text);

      fireEvent.change(que(), { target: { value: 'Cena' } });
      click(category('Comida'));
      click(payment('Tarjeta'));
      press('Enter', { metaKey: true });
      await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({ cantidad }),
      );
    },
  );

  it('follows at each key, and Backspace takes the last digit away', async () => {
    await renderSheet();
    const seen = Array.from('1.234.5', (key) => {
      press(key);
      return shownAmount();
    });
    expect(seen).toEqual([
      '1',
      '1,',
      '1,2',
      '1,23',
      '1.234',
      '1.234,',
      '1.234,5',
    ]);

    for (const left of ['1.234,', '1.234', '123', '12']) {
      press('Backspace');
      expect(shownAmount()).toBe(left);
    }
  });

  it('has at most seven digits before the comma', async () => {
    await renderSheet();
    type('12345678');
    expect(shownAmount()).toBe('1.234.567');
    // There is no room for three more digits, so this dot is a comma.
    type('.899');
    expect(shownAmount()).toBe('1.234.567,89');
  });
});

describe('The date', () => {
  // Only `Date` is faked.
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date('2026-12-25T14:07'),
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'setInterval',
        'clearTimeout',
        'clearInterval',
        'queueMicrotask',
      ],
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const field = () => screen.getByLabelText<HTMLInputElement>('Fecha y hora');
  const pill = () => field().closest('label');
  const typeDate = (value: string) => {
    Reflect.deleteProperty(field(), 'validity');
    fireEvent.change(field(), { target: { value } });
  };
  /** jsdom does not know that a date can be half typed. */
  const typeHalfADate = () => {
    Object.defineProperty(field(), 'validity', {
      configurable: true,
      value: { badInput: true, valid: false },
    });
    fireEvent.change(field(), { target: { value: '' } });
  };
  const savedDate = async () => {
    press('Enter', { metaKey: true });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    return createMock.mock.calls[0][0].fecha;
  };

  it('keeps the day while the month is half typed', async () => {
    await renderSheet();
    fillAll();
    typeDate('2026-12-24T14:07');
    expect(pill()).toHaveTextContent('Ayer, 14:07');

    typeHalfADate();
    // A new value from React would put back what the person has typed.
    expect(field()).toHaveValue('');
    expect(pill()).toHaveTextContent('Ayer, 14:07');

    typeDate('2026-02-24T14:07');
    expect(pill()).toHaveTextContent('24 feb, 14:07');
    expect(await savedDate()).toBe(new Date('2026-02-24T14:07').toISOString());
  });

  it('stops the save while it is half typed, and says so', async () => {
    await renderSheet();
    fillAll();
    typeHalfADate();
    act(() => que().focus());

    press('Enter');
    expect(createMock).not.toHaveBeenCalled();
    expect(field()).toHaveFocus();
    expect(pill()).toHaveTextContent('Fecha incompleta');
    expect(screen.getByRole('button', { name: 'Falta: fecha' })).toBeVisible();

    typeDate('2026-02-24T14:07');
    expect(pill()).toHaveTextContent('24 feb, 14:07');
    expect(await savedDate()).toBe(new Date('2026-02-24T14:07').toISOString());
  });

  it('is not complete with a year of three digits', async () => {
    await renderSheet();
    fillAll();
    for (const year of ['0002', '0020', '0202']) {
      typeDate(`${year}-12-25T14:07`);
      expect(field()).toHaveValue(`${year}-12-25T14:07`);
      expect(pill()).toHaveTextContent('Ahora');
    }
    press('Enter', { metaKey: true });
    await waitFor(() => expect(pill()).toHaveTextContent('Fecha incompleta'));
    expect(createMock).not.toHaveBeenCalled();
  });

  it('is now again when a person empties the field', async () => {
    await renderSheet();
    fillAll();
    typeDate('2026-02-24T14:07');
    typeDate('');
    expect(pill()).toHaveTextContent('Ahora');
    expect(field()).toHaveValue('2026-12-25T14:07');
    expect(await savedDate()).toBe(new Date('2026-12-25T14:07').toISOString());
  });

  it('is now again when the last part is emptied with the keyboard', async () => {
    await renderSheet();
    fillAll();
    typeDate('2026-02-24T14:07');
    typeHalfADate();
    // The value was empty before, so the browser reports no change.
    Reflect.deleteProperty(field(), 'validity');
    fireEvent.keyUp(field(), { key: 'Backspace' });
    expect(pill()).toHaveTextContent('Ahora');
  });

  it('shows the year when it is not this year', async () => {
    await renderSheet();
    typeDate('2025-02-24T14:07');
    expect(pill()).toHaveTextContent('24 feb 2025, 14:07');
  });

  it('is still there after a look at "Escribir con IA"', async () => {
    const thereAndBack = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Escribir con IA' }));
      fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    };
    await renderSheet();
    fillAll();
    typeDate('2026-02-24T14:07');
    thereAndBack();
    expect(field()).toHaveValue('2026-02-24T14:07');
    expect(pill()).toHaveTextContent('24 feb, 14:07');

    typeHalfADate();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(pill()).toHaveTextContent('Fecha incompleta'));
    thereAndBack();
    expect(pill()).toHaveTextContent('24 feb, 14:07');
    expect(await savedDate()).toBe(new Date('2026-02-24T14:07').toISOString());
  });

  it('starts at the time when the window opens, not when the page did', async () => {
    const { rerender } = render(
      <QuickAddSheet open={false} onClose={onClose} />,
    );
    jest.setSystemTime(new Date('2027-01-02T09:30'));
    rerender(<QuickAddSheet open onClose={onClose} />);
    await screen.findByRole('button', { name: 'Comida' });
    expect(field()).toHaveValue('2027-01-02T09:30');
  });
});

describe('The window', () => {
  it('gives the focus back to the button that opened it', async () => {
    render(<Page />);
    const opener = await openFromPage();
    act(() => que().focus());

    press('Escape');
    press('Escape');
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('also does so when "Otra" was open the last time', async () => {
    render(<Page />);
    await openFromPage();
    click(category('Otra'));
    click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const opener = await openFromPage();
    act(() => que().focus());
    press('Escape');
    press('Escape');
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('starts on the amount, also when "Otra" was open the last time', async () => {
    render(<Page />);
    await openFromPage();
    expect(amount()).toHaveFocus();

    click(category('Otra'));
    click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await openFromPage();
    expect(amount()).toHaveFocus();
  });
});

describe('A save', () => {
  const onEntriesChanged = jest.fn();
  function RecordList() {
    useEntriesChanged(onEntriesChanged);
    return null;
  }

  it('tells the list on the page that a record was added', async () => {
    render(<RecordList />);
    await renderSheet();
    fillAll();

    press('Enter');
    await waitFor(() => expect(onEntriesChanged).toHaveBeenCalledTimes(1));
    expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
  });

  it('stores every field of the window', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...OPTIONS, quien: ['Yo', 'Ana'] }),
    });
    await renderSheet();
    fillAll();
    click(screen.getByRole('radio', { name: 'Ingreso' }));
    fireEvent.change(screen.getByLabelText('Quién'), {
      target: { value: 'Ana' },
    });
    fireEvent.change(screen.getByLabelText('Fecha y hora'), {
      target: { value: '2026-02-24T14:07' },
    });
    click(screen.getByRole('button', { name: 'Añadir nota' }));
    fireEvent.change(screen.getByLabelText('Nota'), {
      target: { value: ' De marzo ' },
    });

    press('Enter');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(createMock.mock.calls).toEqual([
      [
        {
          fecha: new Date('2026-02-24T14:07').toISOString(),
          accion: 'Ingreso',
          que: 'Cena',
          cantidad: 7,
          tipo: 'Comida',
          plataforma_pago: 'Tarjeta',
          detalle1: 'De marzo',
          detalle2: '',
          quien: 'Ana',
        },
      ],
    ]);
  });

  it('stores your half of a shared expense, as the window says', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...OPTIONS, plataforma_pago: ['Joyntlanda'] }),
    });
    await renderSheet();
    fillAmountAndQue();
    click(category('Comida'));
    click(payment('Joyntlanda'));
    expect(screen.getByText(/se guardará tu mitad, 3,50/)).toBeInTheDocument();

    press('Enter');
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock.mock.calls[0][0].cantidad).toBe(3.5);
  });

  it('tells nothing when it failed', async () => {
    createMock.mockRejectedValueOnce(new Error('offline'));
    render(<RecordList />);
    await renderSheet();
    fillAll();

    press('Enter');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onEntriesChanged).not.toHaveBeenCalled();
  });

  it('shows its keys on the button once nothing is missing', async () => {
    await renderSheet();
    const button = () =>
      screen.getByRole('button', { name: /^(Falta|Guardar gasto)/ });
    expect(button()).toHaveTextContent('Falta: importe');
    expect(button().querySelector('kbd')).toBeNull();

    fillAll();
    expect(button()).toHaveTextContent(/^Guardar gasto/);
    expect(button().lastElementChild?.tagName).toBe('KBD');
  });
});

describe('Before the app knows who is signed in', () => {
  beforeEach(() => mockSession.mockReturnValue({ status: 'loading' }));

  it('saves: the server knows it', async () => {
    await renderSheet();
    fillAll();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is ready for a sentence and for a photo', async () => {
    await renderSheet();
    click(screen.getByRole('button', { name: 'Escribir con IA' }));
    expect(screen.getByLabelText('Describe tu entrada')).toHaveFocus();
    click(screen.getByRole('button', { name: 'Volver' }));
    click(screen.getByRole('button', { name: 'Foto de recibo' }));
    expect(
      screen.getByLabelText('Sube una foto de un recibo'),
    ).toBeInTheDocument();
  });
});

it('asks a person who is not signed in to sign in again', async () => {
  mockSession.mockReturnValue({ status: 'unauthenticated', data: null });
  await renderSheet();
  fillAll();
  click(screen.getByRole('button', { name: /^Guardar gasto/ }));
  expect(screen.getByText(/Tu sesión ha caducado/)).toBeInTheDocument();
  expect(createMock).not.toHaveBeenCalled();
});

describe('"Escribir con IA"', () => {
  afterEach(() => {
    jest.useRealTimers();
    Reflect.deleteProperty(window, 'matchMedia');
  });

  const sentence = () => screen.getByLabelText('Describe tu entrada');
  const sendButton = () =>
    screen.getByRole('button', { name: /^(Usar IA|Procesando)/ });
  const ERROR = { success: false, error: 'No se ha entendido.' };

  async function openAI() {
    await renderSheet();
    click(screen.getByRole('button', { name: 'Escribir con IA' }));
    (global.fetch as jest.Mock).mockClear();
    fireEvent.change(sentence(), { target: { value: 'cena 23,50' } });
  }
  /** Holds the answer back until the test lets it go. */
  function holdAnswer() {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    (global.fetch as jest.Mock).mockReturnValueOnce(promise);
    return async (answer: unknown) => {
      await act(async () => resolve({ ok: true, json: async () => answer }));
    };
  }

  it('closes the window itself: its form can be the page behind it', async () => {
    await openAI();
    const answer = holdAnswer();
    fireEvent.submit(sentence());
    // The time is the mark of the answer: the same one twice is a new form.
    jest.spyOn(Date, 'now').mockReturnValueOnce(1234);
    await answer({
      success: true,
      parsedData: { que: 'Cena', cantidad: 23.5 },
    });
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith(
      expect.stringMatching(/^\/new\?que=Cena&cantidad=23\.5&.*&at=1234$/),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('drops an answer that comes after "Volver"', async () => {
    await openAI();
    const answer = holdAnswer();
    fireEvent.click(sendButton());
    click(screen.getByRole('button', { name: 'Volver' }));
    await answer({ success: true, parsedData: { cantidad: 23.5 } });
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the cursor in the sentence while it waits and after an error', async () => {
    await openAI();
    const answer = holdAnswer();
    reachWithTab(sendButton());
    fireEvent.click(sendButton());
    expect(sentence()).toHaveFocus();
    expect(sentence()).toBeEnabled();
    expect(sentence()).toHaveAttribute('readonly');

    await answer(ERROR);
    expect(screen.getByText('No se ha entendido.')).toBeInTheDocument();
    expect(sentence()).toHaveFocus();
    expect(sentence()).not.toHaveAttribute('readonly');
  });

  it('takes its error away after four seconds', async () => {
    await openAI();
    const answer = holdAnswer();
    fireEvent.submit(sentence());
    jest.useFakeTimers();
    await answer(ERROR);

    act(() => jest.advanceTimersByTime(3999));
    expect(screen.getByText('No se ha entendido.')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(1));
    expect(screen.queryByText('No se ha entendido.')).toBeNull();
  });

  it('closes the keyboard of a phone, so that the answer is visible', async () => {
    window.matchMedia = jest.fn((query: string) => ({
      matches: query === '(pointer: coarse)',
    })) as unknown as typeof window.matchMedia;
    await openAI();
    // Radix sees another target than in a browser when jsdom blurs a field.
    const blur = jest.spyOn(sentence(), 'blur');
    holdAnswer();
    fireEvent.submit(sentence());
    expect(blur).toHaveBeenCalledTimes(1);
  });

  it('sends one sentence at a time, also soon after an error', async () => {
    await openAI();
    const answer = holdAnswer();
    fireEvent.click(sendButton());
    fireEvent.click(sendButton());
    expect(global.fetch).toHaveBeenCalledTimes(1);
    jest.useFakeTimers();
    await answer(ERROR);

    holdAnswer();
    fireEvent.click(sendButton());
    act(() => jest.advanceTimersByTime(5000));
    jest.useRealTimers();
    fireEvent.click(sendButton());
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  /** Says yes to the paid model, and holds its answer back. */
  async function askPaidModel() {
    await openAI();
    const answer = holdAnswer();
    fireEvent.submit(sentence());
    await answer({ requiresConfirmation: true });
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true });
    const paidAnswer = holdAnswer();
    const yes = screen.getByRole('button', { name: 'Usar modelo de pago' });
    await act(async () => click(yes));
    return paidAnswer;
  }

  it('fills in the form with the answer of the paid model, once', async () => {
    const answer = await askPaidModel();
    await answer({ success: true, parsedData: { que: 'Cena' } });
    expect(mockRouter.push.mock.calls).toEqual([
      [expect.stringMatching(/^\/new\?que=Cena&.*&ai_paid=true&at=\d+$/)],
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('drops an answer of the paid model that comes after "Volver"', async () => {
    const answer = await askPaidModel();
    click(screen.getByRole('button', { name: 'Volver' }));
    await answer({ success: true, parsedData: { cantidad: 23.5 } });
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ['Cancelar', () => click(screen.getByRole('button', { name: 'Cancelar' }))],
    ['Esc', () => press('Escape')],
  ])('has the cursor again after %s to the paid model', async (_, leave) => {
    await openAI();
    const answer = holdAnswer();
    reachWithTab(sendButton());
    fireEvent.click(sendButton());
    await answer({ requiresConfirmation: true });
    const question = screen.getByRole('dialog', { name: /modelos gratuitos/ });
    leave();
    await waitFor(() => expect(question).not.toBeInTheDocument());
    await waitFor(() => expect(sentence()).toHaveFocus());
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('N while a record is being saved', () => {
  /** Holds the answer back until the test lets it go. */
  const holdSave = () => {
    const { promise, resolve, reject } = Promise.withResolvers<undefined>();
    createMock.mockReturnValueOnce(promise);
    return {
      succeed: async () => {
        await act(async () => resolve(undefined));
      },
      fail: async () => {
        await act(async () => reject(new Error('offline')));
      },
    };
  };
  const saveButton = () => screen.getByRole('button', { name: /^Guardar/ });

  it.each([
    ['the amount', () => press('Enter', { metaKey: true })],
    [
      'Qué',
      () => {
        act(() => que().focus());
        press('Enter');
      },
    ],
    [
      'the save button',
      () => {
        reachWithTab(saveButton());
        pressWithEnter();
      },
    ],
  ])('starts the next one, after a save from %s', async (_, save) => {
    await renderSheet();
    fillAll();
    act(() => amount().focus());
    const first = holdSave();
    save();
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    // False: it is not typed into the field.
    expect(press('n')).toBe(false);
    expect(amount()).toHaveFocus();
    expect(shownAmount()).toBe('0');
    expect(que()).toHaveValue('');
    expect(category('Comida')).toHaveAttribute('aria-pressed', 'true');

    press('4');
    await first.succeed();
    expect(toastMock).toHaveBeenCalledWith({
      title: 'Gasto guardado',
      description: expect.stringMatching(/^Cena · 7,00/),
    });
    expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(shownAmount()).toBe('4');
  });

  it('leaves no note, no date and no pick by hand for the next one', async () => {
    await renderSheet();
    fillAll();
    fireEvent.change(screen.getByLabelText('Fecha y hora'), {
      target: { value: '2026-02-24T14:07' },
    });
    click(screen.getByRole('button', { name: 'Añadir nota' }));
    fireEvent.change(screen.getByLabelText('Nota'), {
      target: { value: 'Con Ana' },
    });
    const first = holdSave();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    const start = Date.now();
    press('n');
    press('4');
    fireEvent.change(que(), { target: { value: 'Pan' } });
    // The new lists know this Qué: only a pick by hand would stop them.
    const pan = { tipo: 'Ocio', plataforma_pago: 'Efectivo' };
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...OPTIONS,
        hints: { tipoAccion: {}, byQue: { pan } },
      }),
    });
    await first.succeed();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(2));
    const [next] = createMock.mock.calls[1];
    expect(next).toEqual(expect.objectContaining({ ...pan, detalle1: '' }));
    expect(Date.parse(String(next.fecha))).toBeGreaterThanOrEqual(start);
  });

  it('counts once when it is held down', async () => {
    await renderSheet();
    fillAll();
    const first = holdSave();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    expect(press('n', { repeat: true })).toBe(false);
    expect(shownAmount()).toBe('7');
    await first.succeed();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the newest lists when an older answer comes last', async () => {
    await renderSheet();
    const answers = [1, 2].map(() => {
      const { promise, resolve } = Promise.withResolvers<unknown>();
      (global.fetch as jest.Mock).mockReturnValueOnce(promise);
      return async (tipo: string[]) => {
        await act(async () =>
          resolve({ ok: true, json: async () => ({ ...OPTIONS, tipo }) }),
        );
      };
    });
    for (const saves of [1, 2]) {
      fillAll();
      const { succeed } = holdSave();
      press('Enter', { metaKey: true });
      await waitFor(() => expect(createMock).toHaveBeenCalledTimes(saves));
      press('n');
      await succeed();
    }
    expect(global.fetch).toHaveBeenCalledTimes(3);

    await answers[1](['Comida', 'Mascotas']);
    await answers[0](['Comida']);
    expect(category('Mascotas')).toBeInTheDocument();
  });

  it('finds the save started right after Cmd+Enter', async () => {
    await renderSheet();
    fillAll();
    act(() => que().focus());
    holdSave();
    await act(async () => {
      press('Enter', { metaKey: true });
      // No timer in between: a key could come first and change the old record.
      await Promise.resolve();
      expect(createMock).toHaveBeenCalledTimes(1);
    });
  });

  it('can save the next one before the first save has ended', async () => {
    await renderSheet();
    fillAll();
    const first = holdSave();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    press('n');
    press('4');
    fireEvent.change(que(), { target: { value: 'Pan' } });
    const second = holdSave();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(2));
    expect(createMock.mock.calls.map(([entry]) => entry)).toEqual([
      expect.objectContaining({ que: 'Cena', cantidad: 7 }),
      expect.objectContaining({ que: 'Pan', cantidad: 4 }),
    ]);

    await first.succeed();
    expect(onClose).not.toHaveBeenCalled();
    // Still on its way: it is not saved twice.
    press('Enter');
    expect(createMock).toHaveBeenCalledTimes(2);
    await second.succeed();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('names the record that is missing when its save fails', async () => {
    await renderSheet();
    fillAll();
    const first = holdSave();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    press('n');
    press('4');
    await first.fail();
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      duration: Infinity,
      title: expect.stringMatching(/^No se ha guardado: Cena · 7,00/),
      description: 'Vuelve a añadirlo.',
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(shownAmount()).toBe('4');
  });

  it.each(['Escribir con IA', 'Foto de recibo'])(
    'is not needed before "%s": that starts the next one too',
    async (name) => {
      await renderSheet();
      fillAll();
      const [first, second] = [holdSave(), holdSave()];
      const openView = async (saves: number) => {
        press('Enter', { metaKey: true });
        await waitFor(() => expect(createMock).toHaveBeenCalledTimes(saves));
        click(screen.getByRole('button', { name }));
      };
      await openView(1);
      await first.succeed();
      expect(toastMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: 'Gasto guardado' }),
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name })).toBeInTheDocument();

      click(screen.getByRole('button', { name: 'Volver' }));
      expect(shownAmount()).toBe('0');
      fillAll();
      await openView(2);
      await second.fail();
      expect(toastMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          title: expect.stringMatching(/^No se ha guardado: Cena/),
        }),
      );
      expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
    },
  );

  it('is the only letter that does something', async () => {
    await renderSheet();
    fillAll();
    const first = holdSave();
    press('Enter', { metaKey: true });
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    for (const place of [amount(), que()]) {
      act(() => place.focus());
      for (const key of ['x', '9', ',', 'Backspace']) {
        expect(press(key)).toBe(false);
      }
    }
    await first.fail();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(toastMock).not.toHaveBeenCalled();
    expect(shownAmount()).toBe('7');
    expect(que()).toHaveValue('Cena');
  });

  it('leaves the window alone when it was closed and opened in the meantime', async () => {
    render(<Page />);
    await openFromPage();
    fillAll();
    act(() => que().focus());
    const first = holdSave();
    press('Enter');
    expect(createMock).toHaveBeenCalledTimes(1);
    press('Escape');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await openFromPage();
    press('4');
    await first.succeed();
    expect(shownAmount()).toBe('4');
  });

  it('does not lose a record in silence when the window was closed', async () => {
    render(<Page />);
    await openFromPage();
    fillAll();
    act(() => que().focus());
    const first = holdSave();
    press('Enter');
    expect(createMock).toHaveBeenCalledTimes(1);
    press('Escape');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await first.fail();
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringMatching(/^No se ha guardado: Cena/),
      }),
    );
  });
});
