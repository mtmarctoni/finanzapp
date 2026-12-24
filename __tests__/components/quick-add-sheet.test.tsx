import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';

import { QuickAddSheet } from '@/components/quick-add/quick-add-sheet';
import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
import { useEntriesChanged } from '@/hooks/use-entries-changed';
import { createEntry } from '@/lib/actions';

const mockRouter = { push: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u-1' } } }),
}));
jest.mock('@/lib/actions', () => ({ createEntry: jest.fn() }));
jest.mock('@/hooks/use-toast', () => ({ toast: jest.fn() }));
const mockOpenQuickAdd = jest.fn();
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: mockOpenQuickAdd }),
}));

const createMock = createEntry as jest.MockedFunction<typeof createEntry>;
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

beforeEach(() => {
  jest.clearAllMocks();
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

  it('leaves the cursor in the field of the other row', async () => {
    await renderSheet();
    click(payment('Otra'));
    click(category('Otra'));

    expect(nameField()).toHaveFocus();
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

describe('A missing field', () => {
  const missingButton = () => screen.getByRole('button', { name: /^Falta/ });

  it('gets the cursor, and what gets it is scrolled into view', async () => {
    await renderSheet();
    click(missingButton());
    expect(screen.getByLabelText(/^Importe/)).toHaveFocus();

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

describe('The window', () => {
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
  const openFromPage = async () => {
    const opener = screen.getByRole('button', { name: 'Abrir' });
    act(() => opener.focus());
    fireEvent.click(opener);
    await screen.findByRole('button', { name: 'Comida' });
    return opener;
  };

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
    press('Escape');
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
    const amount = () => screen.getByLabelText(/^Importe/);
    expect(amount()).toHaveFocus();

    click(category('Otra'));
    press('Escape');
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
  const fillAll = () => {
    fillAmountAndQue();
    click(category('Comida'));
    click(payment('Tarjeta'));
  };

  it('tells the list on the page that a record was added', async () => {
    render(<RecordList />);
    await renderSheet();
    fillAll();

    press('Enter');
    await waitFor(() => expect(onEntriesChanged).toHaveBeenCalledTimes(1));
    expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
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
