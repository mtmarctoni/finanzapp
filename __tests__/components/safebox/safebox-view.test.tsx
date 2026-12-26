import { act, fireEvent, render, screen } from '@testing-library/react';

import { SafeboxView } from '@/components/safebox/safebox-view';
import {
  deleteSafeboxMovement,
  getSafebox,
  SafeboxRequestError,
} from '@/lib/safebox-data';
import { replay, type StoredRow } from '@/lib/safebox/replay';
import type { SafeboxState } from '@/types/finance';

import { BOX, count, OLD } from '../../safebox/rows';

jest.mock('@/lib/safebox-data', () => ({
  SafeboxRequestError: class extends Error {},
  getSafebox: jest.fn(),
  createSafeboxMovement: jest.fn(),
  deleteSafeboxMovement: jest.fn(),
}));

/** The box of the example, with a note. */
const NOTED = BOX.map((row) =>
  row.movementType === 'withdrawal' ? { ...row, note: 'a la cartera' } : row,
);
const SECRETS = ['×', '750', '700', '900', 'Quedan', 'Falta', 'cartera'];

const answers = (...stored: StoredRow[]) =>
  jest.mocked(getSafebox).mockResolvedValue(replay(stored));
const settle = async () => {
  await act(async () => {});
};
async function open() {
  render(<SafeboxView />);
  await settle();
}

const html = () => document.body.innerHTML;
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
/** The row of a day, read as one text. */
const row = (day: string) =>
  screen
    .getByText((text) => text.endsWith(day), { selector: 'li *' })
    .closest('li');
const total = () => screen.getByText('Debería haber').nextElementSibling;
const tiles = () =>
  [...(screen.queryByLabelText('Billetes')?.children ?? [])].map((tile) =>
    tile.textContent.replace(/\s/g, ' '),
  );
/** Saves a movement, and the page loads again. */
const save = async () => {
  press('Ingresar');
  press('Un billete de 50 € más');
  fireEvent.click(screen.getByLabelText(/^Después del recuento/));
  press('Guardar ingreso');
  await settle();
};

beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-26T17:00:00Z') });
  jest.mocked(getSafebox).mockReset();
  jest.mocked(deleteSafeboxMovement).mockReset();
  answers(...NOTED);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('has no amount, no bill and no note in the page before Mostrar', async () => {
  await open();
  expect(row('3 dic')).toHaveTextContent('Recuento');
  expect(row('10 dic')).toHaveTextContent('Ingreso');
  expect(row('18 dic')).toHaveTextContent('Retirada');
  expect(row('26 dic')).toHaveTextContent('No cuadra');
  expect(screen.getByText('Contada hoy. No cuadraba.')).toBeInTheDocument();
  // The total, four values of bills, and the rows that are not compared.
  expect(screen.getAllByText('Importe oculto')).toHaveLength(8);
  for (const secret of SECRETS) expect(html()).not.toContain(secret);
});

it('shows all of it with Mostrar, and nothing after Ocultar', async () => {
  await open();
  const hidden = html();
  expect(button('Mostrar')).toHaveAttribute('data-shortcut', 'reveal');

  press('Mostrar');
  expect(total()).toHaveTextContent('750,00€');
  expect(tiles()).toEqual(['500 €× 0', '200 €× 3', '100 €× 1', '50 €× 1']);
  expect(row('3 dic')).toHaveTextContent(
    'Recuento2 × 200 €, 1 × 100 €, 4 × 50 € · 3 dic700,00€',
  );
  expect(row('10 dic')).toHaveTextContent(
    'Ingreso1 × 200 € · 10 dic+200,00€Quedan 900,00€',
  );
  expect(row('18 dic')).toHaveTextContent(
    'Retirada2 × 50 € · 18 dica la cartera-100,00€Quedan 800,00€',
  );
  expect(row('26 dic')).toHaveTextContent(
    'Recuento3 × 200 €, 1 × 100 €, 1 × 50 € · 26 dicFalta 1 billete de 50 €No cuadra750,00€',
  );
  expect(screen.queryByText('Importe oculto')).not.toBeInTheDocument();

  press('Ocultar');
  expect(html()).toBe(hidden);
});

it('hides again by itself', async () => {
  await open();
  press('Mostrar');
  act(() => {
    jest.advanceTimersByTime(61_000);
  });
  expect(html()).not.toContain('750');
  expect(button('Mostrar')).toBeInTheDocument();
});

it('hides when Contar opens, and not when Retirar opens', async () => {
  await open();
  press('Mostrar');
  press('Retirar');
  expect(
    screen.getByRole('dialog', { name: 'Retirar efectivo' }),
  ).toBeInTheDocument();
  expect(total()).toHaveTextContent('750,00€');

  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  press('Contar');
  expect(
    screen.getByRole('dialog', { name: 'Contar efectivo' }),
  ).toBeInTheDocument();
  expect(html()).not.toContain('750');
  await settle();
});

it('says if a count matched, and a start says nothing', async () => {
  answers(count('03', { 50: 5 }), count('10', { 50: 5 }));
  await open();
  expect(row('10 dic')).toHaveTextContent(/dicCuadra$/);
  expect(row('3 dic')).toHaveTextContent(/dic••••Importe oculto$/);
  expect(screen.getByText('Contada hace 16 días. Cuadraba.')).toBeVisible();
  press('Mostrar');
  expect(row('10 dic')).toHaveTextContent(/dicCuadra250,00€$/);
  expect(row('3 dic')).toHaveTextContent(/dic250,00€$/);
});

it('asks for one count while the bills are not known', async () => {
  answers(...OLD);
  await open();
  expect(screen.getByText('Sin contar todavía.')).toBeInTheDocument();
  expect(tiles()).toEqual([]);
  expect(row('1 dic')).toHaveTextContent('Saldo inicial');
  expect(screen.getByText('Ajuste de recuento')).toBeInTheDocument();
  expect(button('Ingresar')).toBeInTheDocument();

  press('Mostrar');
  expect(total()).toHaveTextContent('800,00€');
  expect(row('1 dic')).toHaveTextContent(
    'Saldo inicial1 dic+830,50€Quedan 830,50€',
  );

  press('Contar ahora');
  expect(
    screen.getByRole('dialog', { name: 'Contar efectivo' }),
  ).toBeInTheDocument();
  expect(html()).not.toContain('800');
  await settle();
});

it('shows only that request when there is no row', async () => {
  answers();
  await open();
  expect(screen.getByText('Cuenta los billetes una vez')).toBeInTheDocument();
  expect(screen.getAllByRole('button')).toEqual([button('Contar ahora')]);
  expect(screen.queryByText('Debería haber')).not.toBeInTheDocument();
  expect(screen.queryByText('Historial')).not.toBeInTheDocument();
});

it('loads again after a save', async () => {
  await open();
  answers(count('26', { 100: 6 }));
  await save();
  press('Mostrar');
  expect(total()).toHaveTextContent('600,00€');
});

it('keeps the newest answer when an older one comes later', async () => {
  await open();
  let late: (state: SafeboxState) => void = () => {};
  jest.mocked(getSafebox).mockReturnValueOnce(
    new Promise((resolve) => {
      late = resolve;
    }),
  );
  await save();
  answers(count('26', { 100: 6 }));
  await save();
  await act(async () => late(replay(NOTED)));
  press('Mostrar');
  expect(total()).toHaveTextContent('600,00€');
});

it('shows no old amount when it cannot load, and loads with Reintentar', async () => {
  await open();
  press('Mostrar');
  jest.mocked(getSafebox).mockResolvedValue(null);
  await save();
  expect(screen.getByText('No se pudo cargar la caja.')).toBeInTheDocument();
  expect(html()).not.toContain('750');
  expect(screen.getAllByRole('button')).toEqual([button('Reintentar')]);

  answers(...NOTED);
  press('Reintentar');
  await settle();
  expect(screen.getByText('Debería haber')).toBeInTheDocument();
});

it('asks before a delete, and loads again after it', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  await open();
  press('Eliminar ingreso del 10 dic');
  expect(confirm).toHaveBeenCalledWith('¿Eliminar este movimiento de la caja?');
  expect(deleteSafeboxMovement).not.toHaveBeenCalled();

  confirm.mockReturnValue(true);
  answers(NOTED[0], NOTED[2], NOTED[3]);
  press('Eliminar ingreso del 10 dic');
  await settle();
  expect(deleteSafeboxMovement).toHaveBeenCalledWith(NOTED[1].id);
  expect(screen.queryByText('Ingreso')).not.toBeInTheDocument();
});

it('shows why a delete was refused, and keeps the row', async () => {
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  jest
    .mocked(deleteSafeboxMovement)
    .mockRejectedValueOnce(new SafeboxRequestError('Primero cuenta la caja.'))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await open();
  for (const message of [
    'Primero cuenta la caja.',
    'No se pudo eliminar el movimiento.',
  ]) {
    press('Eliminar ingreso del 10 dic');
    await settle();
    expect(alert).toHaveBeenLastCalledWith(message);
  }
  expect(button('Eliminar ingreso del 10 dic')).toBeEnabled();
  expect(getSafebox).toHaveBeenCalledTimes(1);
});
