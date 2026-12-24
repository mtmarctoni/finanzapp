import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSession } from 'next-auth/react';
import { useState } from 'react';

import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
import { reachedWithKeys } from '@/components/shortcuts/reached-with-keys';

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }));

const useSessionMock = useSession as jest.Mock;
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
  );
}

const CMD_ENTER = { key: 'Enter', metaKey: true };
const note = () => screen.getByLabelText('Nota');

beforeEach(() => {
  jest.useFakeTimers();
  save.mockReset();
  useSessionMock.mockReturnValue({ data: { user: { id: 'u-1' } } });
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
    useSessionMock.mockReturnValue({ data: null });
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

it('follows whether the keys or a click brought the focus to a button', () => {
  renderPage(<button type="button">Gasto</button>);
  press(document.body, { key: 'Tab' });
  screen.getByRole('button').focus();
  expect(reachedWithKeys()).toBe(true);
  fireEvent.pointerDown(screen.getByRole('button'));
  expect(reachedWithKeys()).toBe(false);
});
