import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

type ContentProps = React.ComponentProps<typeof DialogContent>;

/** Like the app: a plain button opens the window through state. */
function Page({ content }: { content?: ContentProps }) {
  const [open, setOpen] = useState(false);
  const [hasRow, setHasRow] = useState(true);
  return (
    <>
      {hasRow && <button onClick={() => setOpen(true)}>Abrir</button>}
      <button onClick={() => setOpen(true)}>Abrir de otra forma</button>
      <input aria-label="Buscar" />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined} {...content}>
          <DialogTitle>Registro</DialogTitle>
          <button onClick={() => setHasRow(false)}>Eliminar</button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function openFrom(name: string) {
  const opener = screen.getByRole('button', { name });
  act(() => opener.focus());
  fireEvent.click(opener);
  return opener;
}

const close = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

// Radix gives the focus back in a timer.
const afterClosing = async () => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
};

it('gives the focus back to the button that opened it, each time', async () => {
  render(<Page />);
  for (const name of ['Abrir', 'Abrir de otra forma']) {
    const opener = openFrom(name);
    expect(screen.getByRole('dialog')).toContainElement(
      document.activeElement as HTMLElement,
    );
    close();
    // oxlint-disable-next-line no-await-in-loop -- the second opening comes after the first closing
    await afterClosing();
    expect(opener).toHaveFocus();
  }
});

it('leaves the focus where it is when something else took it', async () => {
  render(<Page />);
  openFrom('Abrir');
  close();
  act(() => screen.getByLabelText('Buscar').focus());
  await afterClosing();
  expect(screen.getByLabelText('Buscar')).toHaveFocus();
});

it('does nothing when what opened it is gone', async () => {
  render(<Page />);
  openFrom('Abrir');
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
  close();
  await afterClosing();
  expect(document.body).toHaveFocus();
});

it('gives the focus back to the page after one window took the place of another', async () => {
  function RecordAndForm() {
    const [open, setOpen] = useState<'record' | 'form' | null>(null);
    return (
      <>
        <button onClick={() => setOpen('record')}>Ver Alquiler</button>
        <Dialog open={open === 'record'} onOpenChange={() => setOpen(null)}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Alquiler</DialogTitle>
            <button onClick={() => setOpen('form')}>Editar</button>
          </DialogContent>
        </Dialog>
        <Dialog open={open === 'form'} onOpenChange={() => setOpen(null)}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Editar recurrente</DialogTitle>
          </DialogContent>
        </Dialog>
      </>
    );
  }
  render(<RecordAndForm />);
  const opener = openFrom('Ver Alquiler');
  openFrom('Editar');
  await afterClosing();
  expect(
    screen.getByRole('dialog', { name: 'Editar recurrente' }),
  ).toContainElement(document.activeElement as HTMLElement);
  close();
  await afterClosing();
  expect(opener).toHaveFocus();
});

it('remembers the opener before the own onOpenAutoFocus of a window', async () => {
  const onOpenAutoFocus = jest.fn((event: Event) => {
    event.preventDefault();
    screen.getByRole('button', { name: 'Eliminar' }).focus();
  });
  render(<Page content={{ onOpenAutoFocus }} />);
  const opener = openFrom('Abrir');
  expect(onOpenAutoFocus).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Eliminar' })).toHaveFocus();
  close();
  await afterClosing();
  expect(opener).toHaveFocus();
});

it('lets a window decide itself where the focus goes', async () => {
  const onCloseAutoFocus = jest.fn((event: Event) => {
    event.preventDefault();
  });
  render(<Page content={{ onCloseAutoFocus }} />);
  openFrom('Abrir');
  close();
  await afterClosing();
  expect(onCloseAutoFocus).toHaveBeenCalledTimes(1);
  expect(document.body).toHaveFocus();
});
