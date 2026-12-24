import { render, screen } from '@testing-library/react';

import {
  focusFirstField,
  isTouchScreen,
} from '@/components/shortcuts/first-field';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';

function SampleWindow({ children }: { children: React.ReactNode }) {
  return (
    <Dialog open>
      <DialogContent onOpenAutoFocus={focusFirstField}>
        <DialogTitle>Nuevo</DialogTitle>
        <DialogDescription>Una ventana de prueba</DialogDescription>
        <button type="button">Uno</button>
        {children}
      </DialogContent>
    </Dialog>
  );
}

const amount = (
  <input aria-label="Importe" data-first-field defaultValue="12" />
);

/** A device whose main pointer is a finger, or not. */
function setTouchScreen(coarse: boolean) {
  window.matchMedia = jest.fn((query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

it('starts in the marked field, with its text selected', () => {
  render(<SampleWindow>{amount}</SampleWindow>);

  const input = screen.getByLabelText<HTMLInputElement>('Importe');
  expect(input).toHaveFocus();
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 2]);
});

it('keeps the focus on the window itself on a phone', () => {
  setTouchScreen(true);
  render(<SampleWindow>{amount}</SampleWindow>);

  expect(screen.getByRole('dialog')).toHaveFocus();
});

it('takes the window itself when no field is marked', () => {
  render(<SampleWindow>{null}</SampleWindow>);

  expect(screen.getByRole('dialog')).toHaveFocus();
});

it('knows a phone by its main pointer, and nothing else', () => {
  expect(isTouchScreen()).toBe(false);
  setTouchScreen(false);
  expect(isTouchScreen()).toBe(false);
  setTouchScreen(true);
  expect(isTouchScreen()).toBe(true);
});
