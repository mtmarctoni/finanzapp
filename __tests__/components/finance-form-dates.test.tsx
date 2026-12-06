import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { FinanceForm } from '@/components/finance-form';
import { updateEntry } from '@/lib/actions';
import type { Entry } from '@/lib/definitions';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u-1' } } }),
}));
jest.mock('@/lib/actions', () => ({
  createEntry: jest.fn(),
  updateEntry: jest.fn(),
}));

const updateMock = updateEntry as jest.MockedFunction<typeof updateEntry>;

beforeEach(() => {
  updateMock.mockReset();
  global.fetch = jest.fn(async () => ({ ok: false })) as never;
});

function entry(fecha: string): Entry {
  return {
    id: 'e-1',
    fecha,
    tipo: 'Supermercado',
    accion: 'Gasto',
    que: 'Mercadona',
    plataforma_pago: 'Revolut',
    cantidad: 12.5,
    detalle1: '',
    detalle2: '',
    quien: 'Yo',
  } as unknown as Entry;
}

async function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  await waitFor(() => expect(updateMock).toHaveBeenCalled());
  return updateMock.mock.calls[0][1] as { fecha: string; detalle1: string };
}

/**
 * Old entries the previous form stored by other rules: a typed 00:00 in
 * Madrid (the evening before in UTC), and a time inside the autumn clock
 * change. Whatever zone the test runs in, an edit that does not touch the
 * date or time writes the stored instant back unchanged.
 */
describe('FinanceForm keeps the stored instant unless the date or time is edited', () => {
  it.each([
    ['winter Madrid midnight', '2026-02-28T23:00:00.000Z'],
    ['summer Madrid midnight', '2026-06-30T22:00:00.000Z'],
    ['autumn clock change, first 02:30', '2026-10-25T00:30:00.000Z'],
    ['autumn clock change, second 02:30', '2026-10-25T01:30:00.000Z'],
  ])('%s, editing only the note', async (_name, fecha) => {
    render(<FinanceForm entry={entry(fecha)} />);
    fireEvent.change(screen.getByLabelText('Nota'), {
      target: { value: 'cambiado' },
    });
    const saved = await save();
    expect(saved.detalle1).toBe('cambiado');
    expect(saved.fecha).toBe(fecha);
  });

  it('saves a new instant when the time is edited', async () => {
    render(<FinanceForm entry={entry('2026-02-28T23:00:00.000Z')} />);
    const time = screen.getByLabelText('Hora') as HTMLInputElement;
    fireEvent.change(time, { target: { value: '10:15' } });
    const saved = await save();
    expect(saved.fecha).not.toBe('2026-02-28T23:00:00.000Z');
    // 10:15 on the day the entry showed, in the zone the form uses.
    const shownDay = (screen.getByLabelText('Fecha') as HTMLInputElement).value;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const wall = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(saved.fecha));
    expect(wall).toBe(`${shownDay}, 10:15`);
  });

  it('keeps the instant when the device zone changes while the form is open', async () => {
    const stored = '2026-12-01T13:32:00.000Z';
    render(<FinanceForm entry={entry(stored)} />);
    // The owner lands somewhere else before saving.
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    const spy = jest
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockImplementation(function (this: Intl.DateTimeFormat) {
        return { ...real.call(this), timeZone: 'Asia/Tokyo' };
      });
    try {
      fireEvent.change(screen.getByLabelText('Nota'), {
        target: { value: 'cambiado' },
      });
      const saved = await save();
      expect(saved.fecha).toBe(stored);
    } finally {
      spy.mockRestore();
    }
  });
});
