import { act, render, screen } from '@testing-library/react';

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
    render(<Toaster />);
  });

  // The messages live outside React.
  afterEach(dismissAll);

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
