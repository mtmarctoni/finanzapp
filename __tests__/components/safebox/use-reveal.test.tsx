import { act, fireEvent, render, screen } from '@testing-library/react';

import { useReveal } from '@/components/safebox/use-reveal';

function Probe() {
  const { shown, show, hide } = useReveal();
  return (
    <button type="button" onClick={shown ? hide : show}>
      {shown ? 'a la vista' : 'oculto'}
    </button>
  );
}

const press = () => fireEvent.click(screen.getByRole('button'));
const isShown = () => screen.queryByText('a la vista') !== null;
const wait = (seconds: number) =>
  act(() => {
    jest.advanceTimersByTime(seconds * 1000);
  });

/** Without the help of React's test tools: the page must change inside the event. */
function fireAlone(target: EventTarget, type: string) {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  target.dispatchEvent(new Event(type));
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
}

beforeEach(() => {
  jest.useFakeTimers();
  render(<Probe />);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('starts hidden, and hides 60 s after the last use', () => {
  expect(isShown()).toBe(false);
  press();
  wait(59);
  expect(isShown()).toBe(true);
  wait(2);
  expect(isShown()).toBe(false);
});

it.each([
  'pointermove',
  'pointerdown',
  'keydown',
  'wheel',
  'touchmove',
  'scroll',
])('%s starts the 60 s again', (type) => {
  press();
  wait(50);
  // The scroll of a box does not bubble.
  fireEvent(document.body, new Event(type, { bubbles: type !== 'scroll' }));
  wait(50);
  expect(isShown()).toBe(true);
  wait(11);
  expect(isShown()).toBe(false);
});

it('hides as soon as the tab is in the background', () => {
  press();
  jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireAlone(document, 'visibilitychange');
  expect(isShown()).toBe(false);
});

it('hides before the browser keeps the page', () => {
  press();
  fireAlone(window, 'pagehide');
  expect(isShown()).toBe(false);
});

it('hides at the first move after the computer slept', () => {
  press();
  // The timers did not run meanwhile.
  jest.setSystemTime(Date.now() + 2 * 3_600_000);
  expect(isShown()).toBe(true);
  fireEvent.pointerMove(window);
  expect(isShown()).toBe(false);
});

it('starts its 60 s with each time it shows', () => {
  press();
  wait(50);
  press();
  expect(isShown()).toBe(false);
  wait(30);
  press();
  wait(50);
  expect(isShown()).toBe(true);
});
