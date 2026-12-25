import { act, fireEvent, render, screen } from '@testing-library/react';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ToastAction } from '@/components/ui/toast';
import { Toaster } from '@/components/ui/toaster';
import { toast } from '@/hooks/use-toast';

const undo = (
  <ToastAction altText="Deshacer" onClick={() => undefined}>
    Deshacer
  </ToastAction>
);

let shown: ReturnType<typeof toast>[] = [];

const show = (message: Parameters<typeof toast>[0]) =>
  act(() => {
    shown.push(toast(message));
  });

const dismissAll = () =>
  act(() => {
    for (const message of shown) message.dismiss();
    shown = [];
  });

const deleted = () =>
  show({ title: 'Registro eliminado', duration: Infinity, action: undo });

const messages = () =>
  screen
    .queryAllByRole('listitem')
    .map((message) => message.querySelector('.font-semibold')?.textContent);

describe('Toaster', () => {
  beforeEach(() => {
    render(
      <>
        <button type="button">Alquiler</button>
        <Toaster />
      </>,
    );
  });

  // The messages live outside React.
  afterEach(dismissAll);

  it('keeps a message when Esc is pressed outside it, and leaves the key to others', () => {
    deleted();
    const row = screen.getByRole('button', { name: 'Alquiler' });

    expect(fireEvent.keyDown(row, { key: 'Escape' })).toBe(true);
    expect(messages()).toEqual(['Registro eliminado']);
  });

  it('closes a message with Esc when it has the focus', () => {
    deleted();

    const button = screen.getByRole('button', { name: 'Deshacer' });
    button.focus();
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(messages()).toEqual([]);
  });

  it('closes a message with Esc before the window under it', () => {
    const onOpenChange = jest.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Alquiler</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    deleted();
    const inWindow = screen.getByRole('dialog');

    fireEvent.keyDown(inWindow, { key: 'Escape' });
    expect(messages()).toEqual([]);
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.keyDown(inWindow, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps a message that waits for an answer when the next one comes', () => {
    deleted();
    show({ title: 'Registro duplicado' });
    show({ title: 'Gasto guardado' });

    expect(messages()).toEqual(['Registro eliminado', 'Gasto guardado']);
  });

  it('drops a message that waited once it was closed', () => {
    deleted();
    dismissAll();
    show({ title: 'Registro duplicado' });

    expect(messages()).toEqual(['Registro duplicado']);
  });
});
