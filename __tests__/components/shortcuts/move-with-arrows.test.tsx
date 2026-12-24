import { fireEvent, render, screen } from '@testing-library/react';

import { moveWithArrows } from '@/components/shortcuts/move-with-arrows';

const onPress = jest.fn();

function Row({ pick }: { pick?: boolean }) {
  return (
    <div
      role="radiogroup"
      tabIndex={-1}
      onKeyDown={(event) => moveWithArrows(event, { pick })}
    >
      {['Uno', 'Dos', 'Tres', 'Cuatro'].map((name) => (
        <button
          key={name}
          type="button"
          disabled={name === 'Tres'}
          onClick={() => onPress(name)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const button = (name: string) => screen.getByRole('button', { name });

/** Presses a key on the button that has the focus. */
function press(key: string, modifiers: KeyboardEventInit = {}) {
  return fireEvent.keyDown(document.activeElement ?? document.body, {
    key,
    ...modifiers,
  });
}

beforeEach(() => jest.clearAllMocks());

it.each([
  ['ArrowRight', 'Uno', 'Dos'],
  ['ArrowDown', 'Uno', 'Dos'],
  ['ArrowLeft', 'Dos', 'Uno'],
  ['ArrowUp', 'Dos', 'Uno'],
])('%s goes from %s to %s', (key, from, to) => {
  render(<Row />);
  button(from).focus();

  // false: the key is used, so the page does not scroll as well.
  expect(press(key)).toBe(false);

  expect(button(to)).toHaveFocus();
});

it('goes round at both ends', () => {
  render(<Row />);
  button('Uno').focus();

  press('ArrowLeft');
  expect(button('Cuatro')).toHaveFocus();
  press('ArrowRight');
  expect(button('Uno')).toHaveFocus();
});

it('skips a disabled button', () => {
  render(<Row />);
  button('Dos').focus();

  press('ArrowRight');

  expect(button('Cuatro')).toHaveFocus();
});

it('only moves the focus, unless it is told to pick', () => {
  const { unmount } = render(<Row />);
  button('Uno').focus();
  press('ArrowRight');
  expect(onPress).not.toHaveBeenCalled();
  unmount();

  render(<Row pick />);
  button('Uno').focus();
  press('ArrowRight');
  expect(button('Dos')).toHaveFocus();
  expect(onPress.mock.calls).toEqual([['Dos']]);
});

it.each([
  { metaKey: true },
  { ctrlKey: true },
  { altKey: true },
  { shiftKey: true },
])('leaves an arrow with %o to the browser', (modifiers) => {
  render(<Row />);
  button('Uno').focus();

  expect(press('ArrowRight', modifiers)).toBe(true);

  expect(button('Uno')).toHaveFocus();
});

it('leaves every other key alone', () => {
  render(<Row />);
  button('Uno').focus();

  expect(press('Enter')).toBe(true);
  expect(press('a')).toBe(true);

  expect(button('Uno')).toHaveFocus();
});
