import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { QuickAddSheet } from '@/components/quick-add/quick-add-sheet';
import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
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
