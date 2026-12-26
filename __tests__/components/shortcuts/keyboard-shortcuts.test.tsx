import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSession } from 'next-auth/react';
import { use, useState } from 'react';
import { flushSync } from 'react-dom';

import { OPEN_CHAT_EVENT } from '@/components/ai/chat-events';
import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
import {
  PageChangeProvider,
  useGoTo,
} from '@/components/shortcuts/page-change';
import { reachedWithKeys } from '@/components/shortcuts/reached-with-keys';
import { GO_KEYS, GO_WAIT_MS } from '@/config';

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }));

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockOpenQuickAdd = jest.fn();
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: mockOpenQuickAdd }),
}));

const useSessionMock = useSession as jest.Mock;
const SIGNED_IN = {
  status: 'authenticated',
  data: { user: { id: 'u-1' } },
};
const SIGNED_OUT = { status: 'unauthenticated', data: null };
/** The page is there, the answer to "who is signed in" is not. */
const ASKING = { status: 'loading', data: undefined };
const save = jest.fn();

function press(el: Element, init: KeyboardEventInit) {
  const notPrevented = fireEvent.keyDown(el, init);
  act(() => {
    jest.runAllTimers();
  });
  return notPrevented;
}

function SaveButton({
  onSave = save,
  disabled,
}: {
  onSave?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      data-shortcut="save"
      disabled={disabled}
      onClick={() => onSave()}
    >
      Guardar
    </button>
  );
}

function renderPage(ui: React.ReactNode) {
  return render(
    <>
      {ui}
      <KeyboardShortcuts />
    </>,
    { wrapper: PageChangeProvider },
  );
}

/** Lets the next page in. */
let arrive = () => {};

/** Stays on screen after a push, like in the app, until the next page is there. */
function SlowPage({ children }: { children: React.ReactElement }) {
  const [next, setNext] = useState<Promise<string> | null>(null);
  mockPush.mockImplementation((href: string) =>
    setNext(
      new Promise((resolve) => {
        arrive = () => resolve(href);
      }),
    ),
  );
  return next ? <p>{use(next)}</p> : children;
}

const CMD_ENTER = { key: 'Enter', metaKey: true };
const note = () => screen.getByLabelText('Nota');

beforeEach(() => {
  jest.useFakeTimers();
  save.mockReset();
  mockOpenQuickAdd.mockReset();
  mockPush.mockReset();
  Element.prototype.scrollIntoView = jest.fn();
  useSessionMock.mockReturnValue(SIGNED_IN);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('Cmd+Enter', () => {
  const form = (
    <form>
      <input aria-label="Nota" />
      <SaveButton />
    </form>
  );

  it.each([{ metaKey: true }, { ctrlKey: true }])(
    'presses the save button with %p',
    (modifier) => {
      renderPage(form);
      press(note(), { key: 'Enter', ...modifier });
      expect(save).toHaveBeenCalledTimes(1);
    },
  );

  it('stops the browser from sending the form as well', () => {
    renderPage(form);
    expect(press(note(), CMD_ENTER)).toBe(false);
  });

  it.each([
    { key: 'Enter' },
    { ...CMD_ENTER, shiftKey: true },
    { ...CMD_ENTER, altKey: true },
    { key: 's', metaKey: true },
  ])('ignores %p', (init) => {
    renderPage(form);
    expect(press(note(), init)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('counts a key that is held down once', () => {
    renderPage(form);
    press(note(), CMD_ENTER);
    expect(press(note(), { ...CMD_ENTER, repeat: true })).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does not press a button that is off, and still stops the browser', () => {
    renderPage(
      <form>
        <input aria-label="Nota" />
        <SaveButton disabled />
      </form>,
    );
    expect(press(note(), CMD_ENTER)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('leaves the key alone when there is nothing to save', () => {
    renderPage(<input aria-label="Nota" />);
    expect(press(note(), CMD_ENTER)).toBe(true);
  });

  it('does not let Firefox press the button that has the focus', () => {
    renderPage(<button type="button">Ingresar</button>);
    expect(press(screen.getByRole('button'), CMD_ENTER)).toBe(false);
  });

  it('waits for what the key did in the field', () => {
    function TagForm() {
      const [tag, setTag] = useState('');
      return (
        <form>
          <input
            aria-label="Nota"
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              setTag('gasolina');
            }}
          />
          <SaveButton onSave={() => save(tag)} />
        </form>
      );
    }
    renderPage(<TagForm />);
    press(note(), CMD_ENTER);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('gasolina');
  });

  it('saves also when the key has just closed the list it was pressed in', () => {
    // jsdom has none. What has left the page is not visible.
    Element.prototype.checkVisibility = function checkVisibility() {
      return this.isConnected;
    };
    function OpenList() {
      const [open, setOpen] = useState(true);
      if (!open) return null;
      return (
        <div role="dialog">
          <input
            aria-label="Buscar"
            // In a browser React is done before the key gets to the window.
            onKeyDown={() => flushSync(() => setOpen(false))}
          />
        </div>
      );
    }
    try {
      renderPage(
        <form>
          <OpenList />
          <SaveButton />
        </form>,
      );
      press(screen.getByLabelText('Buscar'), CMD_ENTER);
      expect(screen.queryByLabelText('Buscar')).toBeNull();
      expect(save).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'checkVisibility');
    }
  });

  it('leaves a focused link and the Asistente alone', () => {
    renderPage(
      <>
        {form}
        <a href="https://example.com">Registros</a>
        <div data-shortcuts="off">
          <input aria-label="Mensaje" />
        </div>
      </>,
    );
    expect(press(screen.getByRole('link'), CMD_ENTER)).toBe(true);
    expect(press(screen.getByLabelText('Mensaje'), CMD_ENTER)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('does nothing when nobody is signed in', () => {
    useSessionMock.mockReturnValue(SIGNED_OUT);
    renderPage(form);
    expect(press(note(), CMD_ENTER)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('Cmd+Enter with windows', () => {
  const saveWindow = jest.fn();

  beforeEach(() => saveWindow.mockReset());

  it('presses only the button of the open window', () => {
    renderPage(
      <>
        <SaveButton />
        <div role="dialog" data-state="open">
          <input aria-label="Nota" />
          <SaveButton onSave={saveWindow} />
        </div>
      </>,
    );
    press(note(), CMD_ENTER);
    expect(save).not.toHaveBeenCalled();
    expect(saveWindow).toHaveBeenCalledTimes(1);
  });

  it('does not save the page behind a window without a save button', () => {
    renderPage(
      <>
        <SaveButton />
        <div role="dialog" data-state="open">
          <input aria-label="Nota" />
        </div>
      </>,
    );
    press(note(), CMD_ENTER);
    expect(save).not.toHaveBeenCalled();
  });

  it('does not count an open list as a window', () => {
    renderPage(
      <>
        <SaveButton />
        <div data-radix-popper-content-wrapper="">
          <div role="dialog" data-state="open">
            <input aria-label="Nota" />
          </div>
        </div>
      </>,
    );
    press(note(), CMD_ENTER);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe('Enter held down', () => {
  const HELD = { key: 'Enter', repeat: true };

  it('presses the button under the cursor only once', () => {
    renderPage(<button type="button">Editar</button>);
    expect(press(screen.getByRole('button'), { key: 'Enter' })).toBe(true);
    // False: the browser does not press what has the cursor now.
    expect(press(screen.getByRole('button'), HELD)).toBe(false);
  });

  it('still makes new lines in a long text, but not with Cmd', () => {
    renderPage(<textarea aria-label="Nota" />);
    expect(press(note(), HELD)).toBe(true);
    expect(press(note(), { ...HELD, metaKey: true })).toBe(false);
  });
});

it('follows whether the keys or a click brought the focus to a button', () => {
  renderPage(<button type="button">Gasto</button>);
  press(document.body, { key: 'Tab' });
  screen.getByRole('button').focus();
  expect(reachedWithKeys()).toBe(true);
  fireEvent.pointerDown(screen.getByRole('button'));
  expect(reachedWithKeys()).toBe(false);
});

describe('N', () => {
  // Caps Lock makes it a capital.
  it.each(['n', 'N'])('opens Nuevo registro with %s', (key) => {
    renderPage(null);
    expect(press(document.body, { key })).toBe(false);
    expect(mockOpenQuickAdd).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a text field', <input key="t" aria-label="Qué" data-testid="focus" />],
    ['a long text', <textarea key="t" aria-label="Nota" data-testid="focus" />],
    ['a native list', <select key="t" aria-label="Zona" data-testid="focus" />],
    [
      'a button inside a form',
      <form key="t">
        <button type="button" data-testid="focus">
          Gasto
        </button>
      </form>,
    ],
    [
      'a closed list',
      <button
        key="t"
        type="button"
        role="combobox"
        aria-expanded={false}
        aria-controls="list"
        data-testid="focus"
      >
        Comida
      </button>,
    ],
    [
      'an open list',
      <div key="t" data-radix-popper-content-wrapper="">
        <button type="button" data-testid="focus">
          Comida
        </button>
      </div>,
    ],
    [
      'the Asistente',
      <div key="t" data-shortcuts="off">
        <button type="button" data-testid="focus">
          Enviar
        </button>
      </div>,
    ],
  ])('leaves the letter to %s', (_, ui) => {
    renderPage(ui);
    expect(press(screen.getByTestId('focus'), { key: 'n' })).toBe(true);
    expect(mockOpenQuickAdd).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a tick box',
      <input
        key="t"
        type="checkbox"
        aria-label="Seleccionar"
        data-testid="focus"
      />,
    ],
    [
      'a button on the page',
      <button key="t" type="button" data-testid="focus">
        Filtros
      </button>,
    ],
  ])('takes the letter on %s', (_, ui) => {
    renderPage(ui);
    press(screen.getByTestId('focus'), { key: 'n' });
    expect(mockOpenQuickAdd).toHaveBeenCalledTimes(1);
  });

  it.each([
    { metaKey: true },
    { ctrlKey: true },
    { altKey: true },
    { repeat: true },
    { isComposing: true },
  ])('leaves N with %p alone', (init) => {
    renderPage(null);
    expect(press(document.body, { key: 'n', ...init })).toBe(true);
    expect(mockOpenQuickAdd).not.toHaveBeenCalled();
  });

  it('does nothing while a window is open', () => {
    renderPage(
      <div role="dialog" data-state="open">
        <button type="button">Cerrar</button>
      </div>,
    );
    expect(press(screen.getByText('Cerrar'), { key: 'n' })).toBe(true);
    expect(mockOpenQuickAdd).not.toHaveBeenCalled();
  });

  it('does nothing when something on the page has used the key', () => {
    renderPage(
      <button type="button" onKeyDown={(event) => event.preventDefault()}>
        Suyo
      </button>,
    );
    press(screen.getByText('Suyo'), { key: 'n' });
    expect(mockOpenQuickAdd).not.toHaveBeenCalled();
  });

  it('does nothing when nobody is signed in', () => {
    useSessionMock.mockReturnValue(SIGNED_OUT);
    renderPage(null);
    expect(press(document.body, { key: 'n' })).toBe(true);
    expect(mockOpenQuickAdd).not.toHaveBeenCalled();
  });

  it('works while the app still asks who is signed in', () => {
    useSessionMock.mockReturnValue(ASKING);
    renderPage(null);
    expect(press(document.body, { key: 'n' })).toBe(false);
    expect(mockOpenQuickAdd).toHaveBeenCalledTimes(1);
  });

  it.each([ASKING, SIGNED_IN])(
    'does nothing on the sign-in page with %p',
    (session) => {
      window.history.replaceState(null, '', '/auth/signin');
      useSessionMock.mockReturnValue(session);
      renderPage(null);
      expect(press(document.body, { key: 'n' })).toBe(true);
      expect(mockOpenQuickAdd).not.toHaveBeenCalled();
      window.history.replaceState(null, '', '/');
    },
  );
});

/** Presses a key without running the timers, so that G can wait. */
const tap = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });

describe('G and a letter', () => {
  const page = <main>Texto</main>;
  const main = () => screen.getByRole('main');

  it('goes to Registros with G and R, and puts the focus on the page', () => {
    renderPage(page);
    expect(tap('g')).toBe(false);
    expect(tap('r')).toBe(false);
    expect(mockPush.mock.calls).toEqual([['/records']]);
    expect(main()).toHaveFocus();
  });

  it.each(GO_KEYS)('G and $key opens $name', ({ key, href }) => {
    renderPage(page);
    tap('G');
    tap(key.toUpperCase());
    expect(mockPush.mock.calls).toEqual([[href]]);
  });

  it('lets only G focus the page, so a click on it changes nothing', () => {
    renderPage(
      <main>
        <button type="button">Dentro</button>
      </main>,
    );
    expect(main()).not.toHaveAttribute('tabindex');
    tap('g');
    tap('r');
    act(() => screen.getByText('Dentro').focus());
    expect(main()).not.toHaveAttribute('tabindex');
  });

  it('gives no key to the old page until the next one is there', async () => {
    renderPage(
      <main>
        <SlowPage>
          <p>Registros</p>
        </SlowPage>
        <SaveButton />
      </main>,
    );
    tap('g');
    await act(async () => tap('c'));
    expect(screen.getByText('Registros')).toBeInTheDocument();
    press(document.body, CMD_ENTER);
    expect(save).not.toHaveBeenCalled();

    await act(async () => arrive());
    expect(screen.getByText('/investment/crypto')).toBeInTheDocument();
    press(document.body, CMD_ENTER);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('forgets G after a while', () => {
    renderPage(page);
    tap('g');
    act(() => {
      jest.advanceTimersByTime(GO_WAIT_MS);
    });
    expect(tap('r')).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('gives the key after G to G only', () => {
    renderPage(page);
    tap('g');
    expect(tap('n')).toBe(true);
    expect(mockOpenQuickAdd).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    tap('n');
    expect(mockOpenQuickAdd).toHaveBeenCalledTimes(1);
  });

  it('starts again with a second G', () => {
    renderPage(page);
    tap('g');
    tap('g');
    tap('r');
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it.each(['Shift', 'CapsLock', 'Meta', 'Control', 'Alt'])(
    'still waits after %s alone',
    (modifier) => {
      renderPage(page);
      tap('g');
      tap(modifier);
      tap('r');
      expect(mockPush).toHaveBeenCalledTimes(1);
    },
  );

  it('still waits while G is held down', () => {
    renderPage(page);
    tap('g');
    tap('g', { repeat: true });
    tap('r');
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('stays on the page for "ga" typed on a button inside a form', () => {
    renderPage(
      <form>
        <button type="button">Gasto</button>
      </form>,
    );
    screen.getByText('Gasto').focus();
    tap('g');
    tap('a');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('leaves the letter to a field that has the cursor by then', () => {
    renderPage(<input aria-label="Nota" />);
    tap('g');
    note().focus();
    expect(tap('r')).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('goes nowhere from an open window, and the letter does nothing there', () => {
    const edit = jest.fn();
    renderPage(
      <div role="dialog" data-state="open">
        <button type="button" data-shortcut="edit" onClick={edit}>
          Editar
        </button>
      </div>,
    );
    tap('g');
    tap('r');
    tap('g');
    tap('e');
    expect(mockPush).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();

    tap('e');
    expect(edit).toHaveBeenCalledTimes(1);
  });
});

describe('A', () => {
  const opened = jest.fn();

  beforeEach(() => {
    opened.mockReset();
    window.addEventListener(OPEN_CHAT_EVENT, opened);
  });
  afterEach(() => window.removeEventListener(OPEN_CHAT_EVENT, opened));

  it('opens the Asistente, without the letter in its field', () => {
    renderPage(null);
    expect(tap('a')).toBe(false);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('does nothing while a window is open', () => {
    renderPage(<div role="dialog" data-state="open" />);
    expect(tap('a')).toBe(true);
    expect(opened).not.toHaveBeenCalled();
  });
});

describe('M', () => {
  const reveal = jest.fn();
  const button = (
    <button type="button" data-shortcut="reveal" onClick={() => reveal()}>
      Mostrar
    </button>
  );

  beforeEach(() => reveal.mockReset());

  it('presses the button that shows the amounts', () => {
    renderPage(button);
    expect(tap('m')).toBe(false);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('is a letter in a field, and does nothing behind a window', () => {
    const { rerender } = renderPage(
      <>
        <input aria-label="Nota" />
        {button}
      </>,
    );
    note().focus();
    expect(tap('m')).toBe(true);
    rerender(
      <>
        <div role="dialog" data-state="open" />
        {button}
        <KeyboardShortcuts />
      </>,
    );
    expect(tap('m')).toBe(true);
    expect(reveal).not.toHaveBeenCalled();
  });

  it('stays with the browser on a page without amounts to show', () => {
    renderPage(null);
    expect(tap('m')).toBe(true);
  });
});

describe('rows', () => {
  const onEdit = jest.fn();
  const onDuplicate = jest.fn();
  const onDelete = jest.fn();
  let address = 0;

  function Rows({ names }: { names: string[] }) {
    const [shown, setShown] = useState(names);
    const remove = (name: string) => {
      onDelete(name);
      setShown((rows) => rows.filter((row) => row !== name));
    };
    return (
      <ul>
        {shown.map((name) => (
          <li key={name} data-shortcut-row>
            <button type="button">{name}</button>
            <button
              type="button"
              data-shortcut="edit"
              onClick={() => onEdit(name)}
            >
              Editar {name}
            </button>
            <button
              type="button"
              data-shortcut="duplicate"
              onClick={() => onDuplicate(name)}
            >
              Duplicar {name}
            </button>
            <button
              type="button"
              data-shortcut="delete"
              onClick={() => remove(name)}
            >
              Eliminar {name}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  const row = (name: string) => screen.getByRole('button', { name });

  beforeEach(() => {
    for (const fn of [onEdit, onDuplicate, onDelete]) fn.mockReset();
    // The place of a row belongs to an address: a new one for each test.
    address += 1;
    window.history.pushState(null, '', `/teclas-${address}`);
    fireEvent.pointerDown(document.body);
  });

  it('moves with the arrows, also while one is held down', () => {
    renderPage(<Rows names={['A', 'B', 'C']} />);
    expect(tap('ArrowDown')).toBe(false);
    expect(row('A')).toHaveFocus();
    tap('ArrowDown', { repeat: true });
    tap('ArrowDown', { repeat: true });
    expect(row('C')).toHaveFocus();
    tap('ArrowUp');
    expect(row('B')).toHaveFocus();
  });

  it('leaves the arrow to the page where there is no next row', () => {
    renderPage(<Rows names={['A']} />);
    tap('ArrowDown');
    expect(tap('ArrowDown')).toBe(true);
    expect(tap('ArrowUp')).toBe(true);
  });

  it.each([
    { shiftKey: true },
    { metaKey: true },
    { ctrlKey: true },
    { altKey: true },
  ])('leaves an arrow with %p alone', (init) => {
    renderPage(<Rows names={['A']} />);
    expect(tap('ArrowDown', init)).toBe(true);
    expect(document.body).toHaveFocus();
  });

  it('does not move while a window is open', () => {
    renderPage(
      <>
        <Rows names={['A']} />
        <div role="dialog" data-state="open" />
      </>,
    );
    expect(tap('ArrowDown')).toBe(true);
    expect(document.body).toHaveFocus();
  });

  it.each([
    ['e', onEdit],
    ['E', onEdit],
    ['d', onDuplicate],
    ['Backspace', onDelete],
    ['Delete', onDelete],
  ])('%s acts on the marked row', (key, action) => {
    renderPage(<Rows names={['A', 'B']} />);
    tap('ArrowDown');
    tap('ArrowDown');
    expect(tap(key)).toBe(false);
    expect(action.mock.calls).toEqual([['B']]);
  });

  it('does nothing without a marked row, also after a click on one', () => {
    renderPage(<Rows names={['A']} />);
    for (const key of ['e', 'd', 'Backspace']) expect(tap(key)).toBe(true);
    fireEvent.pointerDown(row('A'));
    row('A').focus();
    for (const key of ['e', 'd', 'Backspace']) expect(tap(key)).toBe(true);
    for (const fn of [onEdit, onDuplicate, onDelete]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('does nothing on a page that G is leaving, also in a row reached with Tab', () => {
    renderPage(
      <main aria-busy>
        <Rows names={['A']} />
      </main>,
    );
    expect(tap('ArrowDown')).toBe(true);
    tap('Tab');
    row('A').focus();
    expect(tap('Backspace')).toBe(true);
    expect(onDelete).not.toHaveBeenCalled();
  });

  describe('Enter and Space on a button', () => {
    const button = <button type="button">Eliminar</button>;
    const old = {
      page: (
        <main aria-busy>
          <ul>
            <li data-shortcut-row>{button}</li>
          </ul>
        </main>
      ),
      list: (
        <ul aria-busy>
          <li data-shortcut-row>{button}</li>
        </ul>
      ),
      row: (
        <ul>
          <li data-shortcut-row aria-busy>
            {button}
          </li>
        </ul>
      ),
      window: (
        <div role="dialog" data-state="open" aria-busy>
          {button}
        </div>
      ),
    };

    it.each(Object.entries(old))(
      'do nothing in a %s that is about to change',
      (_name, place) => {
        renderPage(place);
        row('Eliminar').focus();
        // False: the browser does not press the button.
        expect(tap('Enter')).toBe(false);
        expect(tap(' ')).toBe(false);
      },
    );

    it('press it in a row that stays', () => {
      renderPage(
        <ul>
          <li data-shortcut-row>{button}</li>
        </ul>,
      );
      row('Eliminar').focus();
      expect(tap('Enter')).toBe(true);
      expect(tap(' ')).toBe(true);
    });

    it('still search and turn the page above and below old rows', () => {
      renderPage(
        <main aria-busy>
          <input aria-label="Buscar" />
          <button type="button">Siguiente</button>
        </main>,
      );
      for (const el of [screen.getByLabelText('Buscar'), row('Siguiente')]) {
        el.focus();
        expect(tap('Enter')).toBe(true);
        expect(tap(' ')).toBe(true);
      }
    });
  });

  it('deletes once for a key that is held down', () => {
    renderPage(<Rows names={['A', 'B']} />);
    tap('ArrowDown');
    tap('Backspace');
    tap('Backspace', { repeat: true });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('does nothing the second time, when the row is gone', () => {
    renderPage(<Rows names={['A', 'B']} />);
    tap('ArrowDown');
    tap('Backspace');
    tap('Backspace');
    expect(onDelete).toHaveBeenCalledTimes(1);
    tap('ArrowDown');
    expect(row('B')).toHaveFocus();
  });

  it('deletes nothing when Backspace comes at once after E', async () => {
    function EditRow() {
      const goTo = useGoTo();
      return (
        <ul>
          <li data-shortcut-row>
            <button
              type="button"
              data-shortcut="edit"
              onClick={() => goTo('/edit/1')}
            >
              Editar
            </button>
            <button type="button" data-shortcut="delete" onClick={onDelete}>
              Eliminar
            </button>
          </li>
        </ul>
      );
    }
    renderPage(
      <main>
        <SlowPage>
          <EditRow />
        </SlowPage>
      </main>,
    );
    tap('ArrowDown');
    await act(async () => tap('e'));
    expect(row('Editar')).toHaveFocus();
    tap('Backspace');
    expect(onDelete).not.toHaveBeenCalled();

    await act(async () => arrive());
    expect(screen.getByText('/edit/1')).toBeInTheDocument();
  });

  it('acts only in the open window', () => {
    renderPage(
      <>
        <Rows names={['A']} />
        <div role="dialog" data-state="open" hidden />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'Tab' });
    row('A').focus();
    tap('Backspace');
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('gives E to G when it comes after G', () => {
    renderPage(<Rows names={['A']} />);
    tap('ArrowDown');
    tap('g');
    tap('e');
    expect(onEdit).not.toHaveBeenCalled();
    expect(mockPush.mock.calls).toEqual([['/recurring']]);
  });

  describe('from the search field', () => {
    const onSearch = jest.fn((event: React.SyntheticEvent) =>
      event.preventDefault(),
    );
    const search = (
      props: React.InputHTMLAttributes<HTMLInputElement> = {},
    ) => (
      <form role="search" onSubmit={onSearch}>
        <input
          type="search"
          aria-label="Buscar"
          data-shortcut="search"
          defaultValue="cena"
          {...props}
        />
      </form>
    );
    const field = () => screen.getByLabelText<HTMLInputElement>('Buscar');

    beforeEach(() => {
      onSearch.mockClear();
      window.history.pushState(null, '', '?search=cena');
    });

    it('goes with ↓ to the first row, not to the remembered one', () => {
      renderPage(
        <>
          {search()}
          <Rows names={['A', 'B']} />
        </>,
      );
      tap('ArrowDown');
      tap('ArrowDown');
      field().focus();
      expect(tap('ArrowDown')).toBe(false);
      expect(row('A')).toHaveFocus();
    });

    it('searches with ↓ for text that was only typed, and marks no row', () => {
      window.history.pushState(null, '', '?search=luz');
      renderPage(
        <>
          {search()}
          <Rows names={['A']} />
        </>,
      );
      field().focus();
      expect(tap('ArrowDown')).toBe(false);
      expect(onSearch).toHaveBeenCalledTimes(1);
      expect(field()).toHaveFocus();
    });

    it('does not search again while the rows of that search load', () => {
      window.history.pushState(null, '', '?search=luz');
      renderPage(
        <main aria-busy>
          {search()}
          <Rows names={['A']} />
        </main>,
      );
      field().focus();
      tap('ArrowDown');
      expect(onSearch).not.toHaveBeenCalled();
      expect(field()).toHaveFocus();
    });

    it('goes to the first row in a list that filters while one types', () => {
      window.history.pushState(null, '', '?');
      renderPage(
        <>
          <input
            aria-label="Buscar"
            data-shortcut="search"
            defaultValue="cena"
          />
          <Rows names={['A']} />
        </>,
      );
      field().focus();
      expect(tap('ArrowDown')).toBe(false);
      expect(row('A')).toHaveFocus();
    });

    it('leaves ↓ to the field when the field used it', () => {
      renderPage(
        <>
          {search({ onKeyDown: (event) => event.preventDefault() })}
          <Rows names={['A']} />
        </>,
      );
      field().focus();
      tap('ArrowDown');
      expect(field()).toHaveFocus();
    });

    it.each([
      ['another field', { key: 'ArrowDown' }, 'Nota'],
      ['↑', { key: 'ArrowUp' }, 'Buscar'],
      ['⇧↓', { key: 'ArrowDown', shiftKey: true }, 'Buscar'],
    ])('does not leave the field for %s', (_, init, label) => {
      renderPage(
        <>
          {search()}
          <input aria-label="Nota" />
          <Rows names={['A']} />
        </>,
      );
      screen.getByLabelText(label).focus();
      expect(tap(init.key, init)).toBe(true);
      expect(screen.getByLabelText(label)).toHaveFocus();
    });

    it.each([{ key: 'b' }, { key: 'B' }, { key: '/', shiftKey: true }])(
      'goes to the field with %p and selects its text',
      ({ key, ...init }) => {
        renderPage(search());
        expect(tap(key, init)).toBe(false);
        expect(field()).toHaveFocus();
        expect([field().selectionStart, field().selectionEnd]).toEqual([0, 4]);
      },
    );

    it('does nothing with B on a page without a search field', () => {
      renderPage(<Rows names={['A']} />);
      expect(tap('b')).toBe(true);
    });
  });
});

describe('Cmd+Z', () => {
  const undo = jest.fn();
  const message = (
    <button type="button" data-shortcut="undo" onClick={() => undo()}>
      Deshacer
    </button>
  );

  beforeEach(() => undo.mockReset());

  it.each([{ metaKey: true }, { ctrlKey: true }])(
    'presses Deshacer with %p',
    (modifier) => {
      renderPage(message);
      expect(tap('z', modifier)).toBe(false);
      expect(undo).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    {},
    { metaKey: true, shiftKey: true },
    { metaKey: true, altKey: true },
    { metaKey: true, repeat: true },
  ])('does nothing with %p', (init) => {
    renderPage(message);
    expect(tap('z', init)).toBe(true);
    expect(undo).not.toHaveBeenCalled();
  });

  it('leaves the key to a field, and to a window', () => {
    const { rerender } = renderPage(
      <>
        <input aria-label="Nota" />
        {message}
      </>,
    );
    note().focus();
    expect(tap('z', { metaKey: true })).toBe(true);
    rerender(
      <>
        <div role="dialog" data-state="open" />
        {message}
        <KeyboardShortcuts />
      </>,
    );
    expect(tap('z', { metaKey: true })).toBe(true);
    expect(undo).not.toHaveBeenCalled();
  });

  it('leaves the key to the browser when there is nothing to undo', () => {
    renderPage(null);
    expect(tap('z', { metaKey: true })).toBe(true);
  });
});

describe('pages', () => {
  const previous = jest.fn();
  const next = jest.fn();
  const pages = (
    <nav aria-label="Paginación">
      <button type="button" data-shortcut="page-prev" onClick={previous}>
        Anterior
      </button>
      <button type="button" data-shortcut="page-next" onClick={next}>
        Siguiente
      </button>
    </nav>
  );

  beforeEach(() => {
    previous.mockReset();
    next.mockReset();
  });

  it('changes the page with Shift and an arrow, not with the arrow alone', () => {
    renderPage(pages);
    expect(tap('ArrowRight')).toBe(true);
    expect(next).not.toHaveBeenCalled();
    expect(tap('ArrowRight', { shiftKey: true })).toBe(false);
    expect(next).toHaveBeenCalledTimes(1);
    expect(tap('ArrowLeft', { shiftKey: true })).toBe(false);
    expect(previous).toHaveBeenCalledTimes(1);
  });

  it('counts a page key that is held down once', () => {
    renderPage(pages);
    tap('ArrowRight', { shiftKey: true });
    tap('ArrowRight', { shiftKey: true, repeat: true });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('selects text in a field, as always', () => {
    renderPage(
      <>
        <input aria-label="Nota" />
        {pages}
      </>,
    );
    note().focus();
    expect(tap('ArrowRight', { shiftKey: true })).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });
});

it('presses no button that is not on screen', () => {
  // While a page loads, React keeps a second copy of it in a hidden box.
  const hidden = jest.fn();
  const shown = jest.fn();
  renderPage(
    <>
      <button type="button" data-shortcut="undo" onClick={hidden}>
        Copia
      </button>
      <button type="button" data-shortcut="undo" onClick={shown}>
        Deshacer
      </button>
    </>,
  );
  screen.getByText('Copia').checkVisibility = () => false;
  tap('z', { metaKey: true });
  expect(hidden).not.toHaveBeenCalled();
  expect(shown).toHaveBeenCalledTimes(1);
});

it('survives a key event without a key, as some browser extensions send', () => {
  const onError = jest.fn((event: ErrorEvent) => event.preventDefault());
  window.addEventListener('error', onError);
  renderPage(null);
  fireEvent(document.body, new Event('keydown', { bubbles: true }));
  window.removeEventListener('error', onError);
  expect(onError).not.toHaveBeenCalled();
});
