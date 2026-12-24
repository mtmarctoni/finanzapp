import { fireEvent } from '@testing-library/react';

import {
  reachedWithKeys,
  trackInputMode,
} from '@/components/shortcuts/reached-with-keys';

let stop: () => void;
let row: HTMLElement;
let other: HTMLElement;

const addButton = () =>
  document.body.appendChild(document.createElement('button'));

beforeEach(() => {
  stop = trackInputMode();
  row = addButton();
  other = addButton();
});

afterEach(() => {
  stop();
  row.remove();
  other.remove();
});

const press = (key: string) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key });

function tabTo(el: HTMLElement) {
  press('Tab');
  el.focus();
}

function click(el: HTMLElement) {
  fireEvent.pointerDown(el);
  el.focus();
}

it.each(['Tab', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'])(
  '%s counts when it moves the focus',
  (key) => {
    press(key);
    expect(reachedWithKeys()).toBe(false);
    row.focus();
    expect(reachedWithKeys()).toBe(true);
  },
);

it('a click does not count, also on what already has the focus', () => {
  tabTo(row);
  click(other);
  expect(reachedWithKeys()).toBe(false);

  tabTo(row);
  click(row);
  expect(reachedWithKeys()).toBe(false);
});

it('a key that moves nothing does not count', () => {
  click(row);
  press('ArrowRight');
  press('Tab');
  press('Backspace');
  expect(reachedWithKeys()).toBe(false);
});

it.each([
  ['reached with the keys', tabTo, true],
  ['clicked', click, false],
])(
  'a row that was %s is still that when its window gives the focus back',
  (_, goTo, answer) => {
    goTo(row);
    press('Enter');
    tabTo(other);
    press('Escape');
    row.focus();
    expect(reachedWithKeys()).toBe(answer);
  },
);

it('sees a key and a click that something in the page keeps for itself', () => {
  row.addEventListener('keydown', (event) => event.stopPropagation());
  other.addEventListener('pointerdown', (event) => event.stopPropagation());

  row.focus();
  tabTo(other);
  expect(reachedWithKeys()).toBe(true);
  click(other);
  expect(reachedWithKeys()).toBe(false);
});

it('follows nothing after it was stopped', () => {
  stop();
  tabTo(row);
  expect(reachedWithKeys()).toBe(false);
});
