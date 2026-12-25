import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { FinanceForm } from '@/components/finance-form';
import { refreshPendingCaptures } from '@/hooks/use-pending-captures';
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
jest.mock('@/hooks/use-pending-captures', () => ({
  refreshPendingCaptures: jest.fn(async () => {}),
}));
// A plain text box per combobox, labelled by its placeholder.
jest.mock('@/components/ui/combobox', () => ({
  Combobox: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
  }) => (
    <input
      aria-label={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const updateMock = updateEntry as jest.MockedFunction<typeof updateEntry>;

beforeEach(() => {
  updateMock.mockReset();
  (refreshPendingCaptures as jest.Mock).mockClear();
  global.fetch = jest.fn(async () => ({ ok: false })) as never;
});

/**
 * The two shared-account captures as `processCapture` stores them for a
 * 40 € screenshot (pinned in __tests__/api/v1/captures.test.ts, "shared
 * account"): the stored platform decides the stored amount.
 */
const CASES = {
  'screen says shared, memory says a bank': {
    plataforma_pago: 'Joyntlanda',
    cantidad: 20,
    detalle2: 'mitad de 40,00 €',
    otherPlatform: 'BBVA',
    savedAfterSwitch: 40,
  },
  'screen says a bank, memory says shared': {
    plataforma_pago: 'BBVA',
    cantidad: 40,
    detalle2: '',
    otherPlatform: 'Joyntlanda',
    savedAfterSwitch: 20,
  },
} as const;

function capture(c: (typeof CASES)[keyof typeof CASES]): Entry {
  return {
    id: 'e-1',
    fecha: '2026-12-06T13:32:00.000Z',
    tipo: 'Supermercado',
    accion: 'Gasto',
    que: 'Mercadona',
    plataforma_pago: c.plataforma_pago,
    cantidad: c.cantidad,
    detalle1: '',
    detalle2: c.detalle2,
    quien: 'Yo',
  } as unknown as Entry;
}

const amountInput = () =>
  screen.getByLabelText<HTMLInputElement>(/Importe total|Cantidad/);

async function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  await waitFor(() => expect(updateMock).toHaveBeenCalled());
  return updateMock.mock.calls[0][1] as {
    cantidad: number;
    plataforma_pago: string;
  };
}

describe.each(Object.entries(CASES))(
  'a shared-account capture: %s',
  (_name, c) => {
    it('opens with the screenshot total', () => {
      render(<FinanceForm entry={capture(c)} />);
      expect(amountInput().value).toBe('40');
    });

    it('saves the same stored amount when nothing changes', async () => {
      render(<FinanceForm entry={capture(c)} />);
      const saved = await save();
      expect(saved.cantidad).toBe(c.cantidad);
    });

    it('saves the right amount after switching the platform', async () => {
      render(<FinanceForm entry={capture(c)} />);
      fireEvent.change(screen.getByLabelText('Seleccionar plataforma...'), {
        target: { value: c.otherPlatform },
      });
      const saved = await save();
      expect(saved.plataforma_pago).toBe(c.otherPlatform);
      expect(saved.cantidad).toBe(c.savedAfterSwitch);
    });
  },
);

describe('an amount with three decimals', () => {
  // Postgres answers with a text.
  const stored = (platform: string) =>
    ({
      ...capture(CASES['screen says a bank, memory says shared']),
      plataforma_pago: platform,
      cantidad: '12.345',
    }) as unknown as Entry;

  it.each([
    ['the half of 24,69', 'Joyntlanda', '24,69'],
    ['an amount that is not shared', 'BBVA', '12,345'],
  ])('stays the same when nothing changes: %s', async (_name, on, shown) => {
    render(<FinanceForm entry={stored(on)} />);
    expect(amountInput().value).toBe(shown);
    expect((await save()).cantidad).toBe(12.345);
  });
});

it('shows the half of the amount as it is read', () => {
  render(<FinanceForm entry={capture(Object.values(CASES)[0])} />);
  const half = () => screen.queryByText(/se guardará tu mitad/)?.textContent;

  fireEvent.change(amountInput(), { target: { value: '1.234,56' } });
  expect(half()).toMatch(/mitad, 617,28\s€/);
  fireEvent.change(amountInput(), { target: { value: '1.500' } });
  expect(half()).toMatch(/mitad, 750,00\s€/);
  fireEvent.change(amountInput(), { target: { value: '1.34,56' } });
  expect(half()).toBeUndefined();
});
