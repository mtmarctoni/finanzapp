import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  openSafeboxForm,
  type SafeboxFormMode,
  SafeboxFormSheet,
} from '@/components/safebox/safebox-form-sheet';
import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
import {
  createSafeboxMovement,
  getSafebox,
  SafeboxRequestError,
} from '@/lib/safebox-data';
import { NO_BILLS } from '@/lib/safebox/bills';
import { replay, type StoredRow } from '@/lib/safebox/replay';
import type { Bills, SafeboxState } from '@/types/finance';

import { BOX, count, OLD, withdrawal } from '../../safebox/rows';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated' }),
}));
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: jest.fn() }),
}));
jest.mock('@/lib/safebox-data', () => ({
  SafeboxRequestError: class extends Error {},
  createSafeboxMovement: jest.fn(),
  getSafebox: jest.fn(),
}));

const QUESTION = 'Ese día contaste la caja. ¿Fue antes o después?';
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;
const REFUSED = 'No hay tantos billetes de 50 € según lo anotado.';

/** The box of the example before its last count: 800 should be there. */
const UNCOUNTED = BOX.slice(0, 3);
/** What the example counted then: one bill of 50 € is missing. */
const COUNTED = { 200: 3, 100: 1, 50: 1 };

const onOpen = jest.fn();
const onSaved = jest.fn();
const scrollIntoView = jest.fn();

const settle = async () => {
  await act(async () => {});
};
const page = (rows: StoredRow[]) => (
  <>
    <SafeboxFormSheet
      rows={replay(rows).rows}
      onOpen={onOpen}
      onSaved={onSaved}
    />
    <KeyboardShortcuts />
  </>
);
/** Gives back what loads the page again. */
function open(mode: SafeboxFormMode, rows: StoredRow[] = UNCOUNTED) {
  const { rerender } = render(page(rows));
  act(() => openSafeboxForm(mode));
  return (newRows: StoredRow[]) => rerender(page(newRows));
}
/** An answer that waits until the test gives it. */
function late<T>() {
  let give: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => {
    give = resolve;
  });
  return { promise, give };
}

const html = () => document.body.innerHTML;
const button = (name: string) => screen.getByRole('button', { name });
const press = async (name: string) => {
  fireEvent.click(button(name));
  await settle();
};
/** ⌘↵, where the cursor is. */
const pressSaveKey = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: 'Enter',
    metaKey: true,
  });
const field = (bill: number) => screen.getByLabelText(`Billetes de ${bill} €`);
const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const pick = (bills: Partial<Bills>) => {
  for (const [bill, n] of Object.entries(bills)) {
    type(field(Number(bill)), String(n));
  }
};
const day = () => screen.getByLabelText('Fecha');
const answer = (name: RegExp) => screen.getByRole('radio', { name });
/** What was sent. The ids have tests of their own. */
const sent = () =>
  jest
    .mocked(createSafeboxMovement)
    .mock.calls.map(([{ id: _id, ...input }]) => input);
const sentIds = () =>
  jest.mocked(createSafeboxMovement).mock.calls.map(([{ id }]) => id);

/** A window that takes its time to close, as in a browser. jsdom has no animation. */
function closeSlowly() {
  const read = window.getComputedStyle.bind(window);
  jest.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
    Object.defineProperty(read(el, pseudo), 'animationName', {
      get: () => el.getAttribute('data-state'),
    }),
  );
}

/** A device whose main pointer is a finger. */
function setTouchScreen() {
  window.matchMedia = jest.fn((query: string) => ({
    matches: query === '(pointer: coarse)',
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  jest.useFakeTimers({
    now: Date.parse('2026-12-26T17:00:00Z'),
    // The key for saving uses it.
    doNotFake: ['queueMicrotask'],
  });
  jest.mocked(createSafeboxMovement).mockReset().mockResolvedValue();
  jest.mocked(getSafebox).mockReset().mockResolvedValue(replay(UNCOUNTED));
  onSaved.mockReset();
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('Ingresar and Retirar', () => {
  it('starts in the bills of 500 €, and sends bills and no date for today', async () => {
    open('withdrawal');
    expect(
      screen.getByRole('dialog', { name: 'Retirar efectivo' }),
    ).toHaveAccessibleDescription(/no es un gasto/);
    expect(field(500)).toHaveFocus();
    expect(day()).toHaveValue('2026-12-26');
    expect(button('Guardar retirada').querySelector('kbd')).toBeVisible();

    pick({ 50: 1 });
    await press('Guardar retirada');
    expect(sent()).toEqual([
      { movementType: 'withdrawal', bills: { ...NO_BILLS, 50: 1 }, note: null },
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends noon of another day, and the note', async () => {
    open('deposit');
    pick({ 200: 2 });
    type(day(), '2026-12-12');
    type(screen.getByLabelText('Nota (opcional)'), ' del cajero ');
    await press('Guardar ingreso');
    expect(sent()).toEqual([
      {
        movementType: 'deposit',
        bills: { ...NO_BILLS, 200: 2 },
        note: 'del cajero',
        movementDate: new Date('2026-12-12T12:00').toISOString(),
      },
    ]);
  });

  it('asks before or after only on a day with a count', async () => {
    open('withdrawal');
    expect(screen.queryByText(QUESTION)).not.toBeInTheDocument();

    type(day(), '2026-12-03');
    expect(
      screen.getByRole('radiogroup', { name: QUESTION }),
    ).toBeInTheDocument();
    fireEvent.click(answer(/^Antes/));
    expect(answer(/^Antes/)).toBeChecked();

    // Another day starts again.
    type(day(), '2026-12-04');
    expect(screen.queryByText(QUESTION)).not.toBeInTheDocument();
    type(day(), '2026-12-03');
    expect(answer(/^Después/)).toBeChecked();

    fireEvent.click(answer(/^Antes/));
    pick({ 50: 1 });
    await press('Guardar retirada');
    expect(sent()).toEqual([
      expect.objectContaining({ movementDate: '2026-12-03T10:59:59.999Z' }),
    ]);
  });

  it('has "after" selected after a match', async () => {
    open('withdrawal', [count('03', { 50: 5 }), count('26', { 50: 5 })]);
    expect(answer(/^Después/)).toBeChecked();
    pick({ 50: 1 });
    await press('Guardar retirada');
    expect(sent()).toEqual([
      { movementType: 'withdrawal', bills: { ...NO_BILLS, 50: 1 }, note: null },
    ]);
  });

  it('has nothing selected after a difference, and does not save without an answer', async () => {
    open('withdrawal', BOX);
    expect(answer(/^Antes/)).not.toBeChecked();
    expect(answer(/^Después/)).not.toBeChecked();

    pick({ 50: 1 });
    await press('Guardar retirada');
    expect(screen.getByRole('radiogroup')).toHaveAccessibleDescription(
      'Elige si fue antes o después del recuento',
    );
    expect(answer(/^Antes/)).toHaveFocus();
    expect(createSafeboxMovement).not.toHaveBeenCalled();

    // Another day has its own question.
    type(day(), '2026-12-03');
    await settle();
    expect(answer(/^Después/)).toBeChecked();
    expect(screen.getByRole('radiogroup')).toBeValid();
    type(day(), '2026-12-26');

    fireEvent.click(answer(/^Antes/));
    await press('Guardar retirada');
    expect(sent()).toEqual([
      expect.objectContaining({ movementDate: '2026-12-26T10:59:59.999Z' }),
    ]);
  });

  it('asks when a count that was just saved comes after the window opened', () => {
    const load = open('withdrawal');
    expect(screen.queryByText(QUESTION)).not.toBeInTheDocument();
    load(BOX);
    expect(answer(/^Antes/)).not.toBeChecked();
    expect(answer(/^Después/)).not.toBeChecked();
  });

  it('asks again when one more count comes after the answer', async () => {
    const counts = [count('03', { 50: 5 }), count('26', { 50: 5 })];
    const load = open('withdrawal', counts);
    fireEvent.click(answer(/^Antes/));
    fireEvent.click(answer(/^Después/));
    // Else "after the first one" would now mean "between the two".
    load([...counts, count('2026-12-26T16:00:00Z', { 50: 4 })]);
    expect(answer(/^Entre/)).not.toBeChecked();

    pick({ 50: 1 });
    await press('Guardar retirada');
    expect(createSafeboxMovement).not.toHaveBeenCalled();
    fireEvent.click(answer(/^Entre/));
    await press('Guardar retirada');
    expect(sent()).toEqual([
      expect.objectContaining({ movementDate: '2026-12-26T15:59:59.999Z' }),
    ]);
  });

  it('says that a movement before a count does not change the cash now', async () => {
    open('withdrawal', BOX);
    const hint = (when: string) =>
      `Va antes del recuento del ${when}, así que no cambia lo que hay ahora.`;
    expect(screen.queryByText(/^Va antes/)).not.toBeInTheDocument();
    fireEvent.click(answer(/^Antes/));
    expect(screen.getByText(hint('26 dic'))).toBeInTheDocument();
    fireEvent.click(answer(/^Después/));
    expect(screen.queryByText(/^Va antes/)).not.toBeInTheDocument();

    type(day(), '2026-12-12');
    expect(screen.getByText(hint('26 dic'))).toBeInTheDocument();
    type(day(), '2026-12-02');
    expect(screen.getByText(hint('3 dic'))).toBeInTheDocument();
    // An empty day, and a year that is still being typed.
    for (const value of ['', '0202-12-12']) {
      type(day(), value);
      expect(screen.queryByText(/^Va antes/)).not.toBeInTheDocument();
    }
  });

  it('says at the field what is missing or wrong, and sends nothing', async () => {
    open('deposit');
    act(() => day().focus());
    await press('Guardar ingreso');
    expect(screen.getByText('Elige al menos un billete')).toBeInTheDocument();
    expect(field(500)).toHaveFocus();

    pick({ 50: 1 });
    await settle();
    expect(
      screen.queryByText('Elige al menos un billete'),
    ).not.toBeInTheDocument();

    for (const [value, message] of [
      ['2026-12-27', 'La fecha no puede ser futura'],
      ['0930-12-24', 'El año no es válido'],
      ['', 'La fecha es requerida'],
    ]) {
      act(() => field(500).focus());
      type(day(), value);
      await press('Guardar ingreso');
      expect(day()).toHaveAccessibleDescription(message);
      expect(day()).toHaveFocus();
    }
    expect(createSafeboxMovement).not.toHaveBeenCalled();
  });

  it('keeps the bills and shows the reason when the server refuses', async () => {
    jest
      .mocked(createSafeboxMovement)
      .mockRejectedValueOnce(new SafeboxRequestError(REFUSED))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    open('withdrawal');
    pick({ 50: 9 });
    for (const reason of [REFUSED, 'No se pudo guardar el movimiento.']) {
      await press('Guardar retirada');
      expect(screen.getByRole('alert')).toHaveTextContent(reason);
      expect(field(50)).toHaveValue('9');
      expect(field(500)).toHaveFocus();
    }
    expect(onSaved).not.toHaveBeenCalled();

    await press('Guardar retirada');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('sends the same id until its window closes, so a lost answer makes no second row', async () => {
    jest
      .mocked(createSafeboxMovement)
      .mockRejectedValueOnce(new TypeError('Load failed'));
    open('withdrawal');
    pick({ 50: 1 });
    await press('Guardar retirada');
    // Also when something was corrected in between.
    pick({ 50: 2 });
    await press('Guardar retirada');

    act(() => openSafeboxForm('withdrawal'));
    pick({ 50: 1 });
    await press('Guardar retirada');

    const [first, again, next] = sentIds();
    expect(first).toMatch(UUID);
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it('brings the reason into view once', async () => {
    jest.mocked(createSafeboxMovement).mockRejectedValueOnce(new Error());
    open('deposit');
    pick({ 50: 1 });
    await press('Guardar ingreso');
    act(() => jest.advanceTimersByTime(100));
    expect(scrollIntoView.mock.contexts).toEqual([screen.getByRole('alert')]);

    type(screen.getByLabelText('Nota (opcional)'), 'Del cajero');
    await settle();
    act(() => jest.advanceTimersByTime(100));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('saves once when it is pressed twice', async () => {
    closeSlowly();
    open('deposit');
    pick({ 50: 1 });
    fireEvent.click(button('Guardar ingreso'));
    fireEvent.click(button('Guardando…'));
    await settle();
    // The window is still there while it closes.
    await press('Guardar ingreso');
    expect(createSafeboxMovement).toHaveBeenCalledTimes(1);
  });

  it('closes only its own window when an old save ends late', async () => {
    const stored = late<void>();
    jest.mocked(createSafeboxMovement).mockReturnValueOnce(stored.promise);
    open('deposit');
    pick({ 50: 1 });
    await press('Guardar ingreso');
    fireEvent.keyDown(field(500), { key: 'Escape' });
    act(() => openSafeboxForm('withdrawal'));
    pick({ 100: 1 });

    await act(async () => stored.give());
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('dialog', { name: 'Retirar efectivo' }),
    ).toBeInTheDocument();
    expect(field(100)).toHaveValue('1');
  });
});

describe('Contar', () => {
  const MISSING = 'Falta 1 billete de 50 €';

  it('never shows what should be there', async () => {
    open('count');
    expect(
      screen.getByRole('dialog', { name: 'Contar efectivo' }),
    ).toHaveAccessibleDescription(
      'Cuenta los billetes que hay en la caja. Después la app te dice si cuadra.',
    );
    expect(field(500)).toHaveFocus();
    expect(html()).not.toContain('800');

    pick(COUNTED);
    await press('Comparar');
    expect(screen.getByText(MISSING)).toBeInTheDocument();
    expect(html()).not.toContain('800');
  });

  it('compares with the data of now, not with the rows of the page', async () => {
    jest
      .mocked(getSafebox)
      .mockResolvedValue(replay([...UNCOUNTED, withdrawal('26', { 50: 1 })]));
    open('count');
    pick(COUNTED);
    await press('Comparar');
    expect(screen.getByText('Cuadra. Recuento guardado.')).toBeInTheDocument();
  });

  it('saves a match at once, and the page has it before the window closes', async () => {
    open('count');
    pick({ 200: 3, 100: 1, 50: 2 });
    await press('Comparar');
    expect(sent()).toEqual([
      { movementType: 'count', bills: { 500: 0, 200: 3, 100: 1, 50: 2 } },
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);

    const dialog = screen.getByRole('dialog', { name: 'Contar efectivo' });
    expect(dialog).toHaveTextContent('Cuadra. Recuento guardado.');
    expect(screen.queryByLabelText(/^Billetes/)).not.toBeInTheDocument();
    // The second one is the X of the window.
    expect(screen.getAllByRole('button', { name: 'Cerrar' })[0]).toHaveFocus();
    pressSaveKey();
    await settle();
    expect(createSafeboxMovement).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(dialog).not.toBeInTheDocument();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('names what is missing and since when, and saves only with Guardar recuento', async () => {
    open('count');
    pick(COUNTED);
    await press('Comparar');
    expect(screen.getByRole('alert')).toHaveTextContent(
      `${MISSING}El 3 dic fue el primer recuento. Desde entonces hay 1 ingreso y 1 retirada. ¿Olvidaste anotar algo?Si lo recuerdas más tarde, anótalo con su fecha.`,
    );
    expect(createSafeboxMovement).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(100));
    expect(scrollIntoView.mock.contexts).toEqual([screen.getByRole('alert')]);

    expect(button('Guardar recuento')).toHaveAttribute('data-shortcut', 'save');
    expect(button('Guardar recuento').querySelector('kbd')).toBeVisible();
    await press('Guardar recuento');
    expect(sent()).toEqual([
      { movementType: 'count', bills: { ...NO_BILLS, ...COUNTED } },
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('saves once when Guardar recuento is pressed twice', async () => {
    closeSlowly();
    open('count');
    pick(COUNTED);
    await press('Comparar');
    fireEvent.click(button('Guardar recuento'));
    fireEvent.click(button('Guardando…'));
    await settle();
    // The window is still there while it closes.
    await press('Guardando…');
    expect(createSafeboxMovement).toHaveBeenCalledTimes(1);
  });

  it('keeps the numbers with Volver a contar', async () => {
    open('count');
    pick({ 500: 7, ...COUNTED });
    act(() => button('Comparar').focus());
    await press('Comparar');
    await press('Volver a contar');
    expect(screen.queryByText(/^Sobran/)).not.toBeInTheDocument();
    expect(field(200)).toHaveValue('3');
    expect(field(500)).toHaveFocus();
    // The next digit takes the place of the old number.
    expect(field(500)).toHaveProperty('selectionStart', 0);
    expect(field(500)).toHaveProperty('selectionEnd', 1);
    expect(button('Comparar')).toBeEnabled();
    expect(createSafeboxMovement).not.toHaveBeenCalled();
  });

  it('compares again after a changed number', async () => {
    open('count');
    pick(COUNTED);
    await press('Comparar');
    pick({ 50: 2 });
    expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Guardar recuento' }),
    ).not.toBeInTheDocument();
    await press('Comparar');
    expect(getSafebox).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Cuadra. Recuento guardado.')).toBeInTheDocument();
  });

  it('leaves the cursor in the field, and else puts it on Volver a contar', async () => {
    open('count');
    pick(COUNTED);
    act(() => field(50).focus());
    pressSaveKey();
    await settle();
    expect(screen.getByText(MISSING)).toBeInTheDocument();
    expect(field(50)).toHaveFocus();

    pick({ 50: 0 });
    act(() => button('Comparar').focus());
    await press('Comparar');
    expect(button('Volver a contar')).toHaveFocus();
  });

  it('opens no keyboard on a touch screen', async () => {
    setTouchScreen();
    open('count');
    expect(screen.getByRole('dialog')).toHaveFocus();
    pick(COUNTED);
    await press('Comparar');
    await press('Volver a contar');
    for (const input of screen.getAllByRole('textbox')) {
      expect(input).not.toHaveFocus();
    }
  });

  it('saves the very first count without comparing', async () => {
    jest.mocked(getSafebox).mockResolvedValue(replay([]));
    open('count', []);
    pick(COUNTED);
    await press('Comparar');
    expect(createSafeboxMovement).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Recuento guardado.')).toBeInTheDocument();
    expect(html()).not.toContain('Cuadra');
  });

  it('shows how the first count with bills differs from the old total', async () => {
    jest.mocked(getSafebox).mockResolvedValue(replay(OLD));
    open('count', OLD);
    pick(COUNTED);
    await press('Comparar');
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^Faltan 50,00 €Es el primer recuento con billetes\./,
    );
    expect(createSafeboxMovement).not.toHaveBeenCalled();
  });

  it('does nothing at a second ⌘↵ while it compares', async () => {
    const now = late<SafeboxState | null>();
    jest.mocked(getSafebox).mockReturnValueOnce(now.promise);
    open('count');
    pick(COUNTED);
    pressSaveKey();
    await settle();
    expect(button('Comparando…')).toBeDisabled();
    pressSaveKey();
    await settle();
    expect(getSafebox).toHaveBeenCalledTimes(1);

    // The answer belongs to the numbers of the first press.
    pick({ 50: 2 });
    expect(field(50)).toHaveValue('1');
    await act(async () => now.give(replay(UNCOUNTED)));
    expect(screen.getByText(MISSING)).toBeInTheDocument();
    expect(createSafeboxMovement).not.toHaveBeenCalled();
  });

  it('saves nothing when the window closes while it compares', async () => {
    const now = late<SafeboxState | null>();
    jest.mocked(getSafebox).mockReturnValueOnce(now.promise);
    open('count');
    pick({ 200: 3, 100: 1, 50: 2 });
    await press('Comparar');
    fireEvent.keyDown(field(50), { key: 'Escape' });
    await act(async () => now.give(replay(UNCOUNTED)));
    expect(createSafeboxMovement).not.toHaveBeenCalled();
  });

  it.each(['comparing', 'saving'])(
    'keeps the numbers when the connection drops while %s',
    async (step) => {
      const failure =
        step === 'comparing'
          ? 'No se pudo comparar. Inténtalo de nuevo.'
          : 'No se pudo guardar el recuento.';
      if (step === 'comparing') {
        jest.mocked(getSafebox).mockResolvedValueOnce(null);
      } else {
        jest
          .mocked(createSafeboxMovement)
          .mockRejectedValueOnce(new TypeError('Failed to fetch'));
      }
      open('count');
      pick({ 200: 3, 100: 1, 50: 2 });
      await press('Comparar');
      expect(screen.getByRole('alert')).toHaveTextContent(failure);
      expect(field(200)).toHaveValue('3');
      expect(onSaved).not.toHaveBeenCalled();

      await press('Comparar');
      expect(
        screen.getByText('Cuadra. Recuento guardado.'),
      ).toBeInTheDocument();
      expect(onSaved).toHaveBeenCalledTimes(1);
      // The first one may be stored, and only its answer got lost.
      const [first, again = first] = sentIds();
      expect(first).toMatch(UUID);
      expect(again).toBe(first);
    },
  );

  it('keeps the numbers and the buttons when Guardar recuento fails', async () => {
    jest
      .mocked(createSafeboxMovement)
      .mockRejectedValueOnce(new SafeboxRequestError(REFUSED));
    open('count');
    pick(COUNTED);
    await press('Comparar');
    await press('Guardar recuento');
    expect(screen.getByText(REFUSED)).toBeInTheDocument();
    expect(screen.getByText(MISSING)).toBeInTheDocument();
    expect(field(200)).toHaveValue('3');

    await press('Guardar recuento');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const [first, again] = sentIds();
    expect(first).toMatch(UUID);
    expect(again).toBe(first);
  });
});
