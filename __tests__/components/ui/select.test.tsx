import { fireEvent, render, screen } from '@testing-library/react';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

beforeAll(() => {
  // jsdom has none of these, and an open Radix Select calls them.
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = jest.fn();
  Element.prototype.hasPointerCapture = jest.fn(() => false);
});

function renderSelect(onKeyDown?: React.KeyboardEventHandler) {
  render(
    <Select defaultValue="monthly">
      <SelectTrigger aria-label="Frecuencia" onKeyDown={onKeyDown}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="monthly">Mensual</SelectItem>
        <SelectItem value="weekly">Semanal</SelectItem>
      </SelectContent>
    </Select>,
  );
  return screen.getByRole('combobox', { name: 'Frecuencia' });
}

it.each([
  ['Cmd', { metaKey: true }],
  ['Ctrl', { ctrlKey: true }],
])('stays closed on %s+Enter, which saves the form', (_name, modifier) => {
  const trigger = renderSelect();
  fireEvent.keyDown(trigger, { key: 'Enter', ...modifier });

  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

it('opens on a plain Enter', () => {
  fireEvent.keyDown(renderSelect(), { key: 'Enter' });

  expect(screen.getByRole('listbox')).toBeInTheDocument();
});

it("still runs the caller's own onKeyDown", () => {
  const onKeyDown = jest.fn();
  const trigger = renderSelect(onKeyDown);
  fireEvent.keyDown(trigger, { key: 'Enter', metaKey: true });

  expect(onKeyDown).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

it('writes out its Tab stop, because Safari skips plain buttons', () => {
  expect(renderSelect()).toHaveAttribute('tabindex', '0');
});
