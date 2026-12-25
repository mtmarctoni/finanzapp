import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { CryptoTransactionForm } from '@/components/crypto/crypto-transaction-form';
import {
  createCryptoTransaction,
  getCryptoMarketPrices,
  updateCryptoTransaction,
} from '@/lib/crypto-data';
import type { CryptoTransaction } from '@/types/finance';

const SIGNED_IN = {
  data: { user: { id: 'test-user' } },
  status: 'authenticated',
};
let mockSession: object = SIGNED_IN;
jest.mock('next-auth/react', () => ({ useSession: () => mockSession }));

jest.mock('next/navigation', () => ({
  useRouter: jest.fn(() => ({
    push: jest.fn(),
    replace: jest.fn(),
    refresh: jest.fn(),
    back: jest.fn(),
  })),
  useSearchParams: jest.fn(() => new URLSearchParams()),
  usePathname: jest.fn(() => '/investment/crypto/new'),
}));

jest.mock('@/lib/crypto-data', () => ({
  getCryptoOptions: jest.fn().mockResolvedValue({
    cryptoSymbols: ['BTC', 'ETH'],
    wallets: ['Wallet1', 'Wallet2'],
    transactionTypes: [
      { value: 'deposit', label: 'Depósito' },
      { value: 'genesis', label: 'Génesis' },
      { value: 'exchange', label: 'Intercambio' },
    ],
  }),
  getCryptoMarketPrices: jest.fn().mockResolvedValue([]),
  createCryptoTransaction: jest.fn(),
  updateCryptoTransaction: jest.fn(),
}));

describe('CryptoTransactionForm', () => {
  const update = jest.mocked(updateCryptoTransaction);
  const deposit = {
    id: 't1',
    transactionDate: '2026-01-15T00:00:00.000Z',
    transactionType: 'deposit',
    cryptoSymbol: 'BTC',
    amount: 2,
  } as unknown as CryptoTransaction;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the form title', async () => {
    render(<CryptoTransactionForm />);

    await waitFor(() => {
      expect(screen.getByText('Nueva transacción cripto')).toBeInTheDocument();
    });
  });

  it('moves the cursor to a missing coin', async () => {
    render(<CryptoTransactionForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Criptomoneda')).toHaveFocus(),
    );
    expect(
      screen.getByText('El símbolo de la cripto es requerido'),
    ).toBeInTheDocument();
  });

  it('stores nothing when the time was typed over the year', async () => {
    render(<CryptoTransactionForm />);
    const date = screen.getByLabelText('Fecha');
    fireEvent.change(date, { target: { value: '0930-12-24' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('El año no es válido')).toBeInTheDocument();
    expect(date).toHaveFocus();
    expect(createCryptoTransaction).not.toHaveBeenCalled();
  });

  describe('the numbers', () => {
    const UNREADABLE = 'Número no válido. Escríbelo así: 1.234,56';
    const AMOUNT = 'Cantidad';
    const PRICE = 'Precio por unidad (EUR)';
    const TOTAL = 'Total (EUR)';
    const FEE = 'Comisión';
    const field = (label: string) => screen.getByLabelText(label);
    const type = (label: string, value: string) =>
      fireEvent.change(field(label), { target: { value } });

    async function edit(stored: Partial<CryptoTransaction> = {}) {
      const transaction = {
        id: 't1',
        transactionDate: '2026-01-15T00:00:00.000Z',
        transactionType: 'deposit',
        cryptoSymbol: 'ETH',
        amount: 2,
        ...stored,
      } as CryptoTransaction;
      update.mockResolvedValue(transaction);
      await act(async () => {
        render(<CryptoTransactionForm transaction={transaction} />);
      });
    }

    async function save() {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
      });
      return update.mock.lastCall?.[1];
    }

    it('are read the Spanish way, with many decimals', async () => {
      await edit();
      type(AMOUNT, '1.234,56');
      type(PRICE, '1.234');
      type(FEE, '0,00000001');
      expect(field(AMOUNT)).toHaveValue('1.234,56');
      expect(await save()).toMatchObject({
        amount: 1234.56,
        priceAtTransaction: 1.234,
        fee: 0.00000001,
      });
    });

    it('stay the same when nobody changes them', async () => {
      const numbers = {
        amount: 1234.5678,
        priceAtTransaction: 0.86123456,
        fee: 0.00000001,
      };
      await edit(numbers);
      expect(field(AMOUNT)).toHaveValue('1234,5678');
      expect(field(PRICE)).toHaveValue('0,86123456');
      expect(field(TOTAL)).toHaveValue('1063,25');
      expect(field(FEE)).toHaveValue('0,00000001');
      expect(await save()).toMatchObject(numbers);
    });

    it('may be empty when they are optional', async () => {
      await edit({ priceAtTransaction: 5, fee: 1 });
      type(PRICE, '');
      type(FEE, '');
      expect(await save()).toMatchObject({ priceAtTransaction: null, fee: 0 });
    });

    it('are not saved without a Cantidad', async () => {
      await edit();
      type(AMOUNT, '');
      await save();
      expect(update).not.toHaveBeenCalled();
      expect(field(AMOUNT)).toHaveFocus();
      expect(field(AMOUNT)).toHaveAccessibleDescription(
        'La cantidad debe ser mayor a 0',
      );
    });

    it.each(['deposit', 'withdrawal', 'genesis'] as const)(
      'keep the price of a %s',
      async (transactionType) => {
        await edit({ transactionType });
        type(PRICE, '12,5');
        expect(await save()).toMatchObject({ priceAtTransaction: 12.5 });
      },
    );

    it.each([AMOUNT, PRICE, FEE, TOTAL])(
      'are not saved when %s cannot be read',
      async (label) => {
        await edit();
        type(label, '1.34,56');
        await save();
        expect(update).not.toHaveBeenCalled();
        expect(field(label)).toHaveFocus();
        expect(field(label)).toHaveAccessibleDescription(
          expect.stringContaining(UNREADABLE),
        );

        type(label, '1,5');
        await save();
        expect(update).toHaveBeenCalledTimes(1);
      },
    );

    it('are not saved when Cantidad recibida cannot be read', async () => {
      await edit({ transactionType: 'exchange', toCryptoSymbol: 'BTC' });
      type('Cantidad recibida', '12.34.56');
      await save();
      expect(update).not.toHaveBeenCalled();
      expect(field('Cantidad recibida')).toHaveFocus();

      type('Cantidad recibida', '0,5');
      expect(await save()).toMatchObject({ toAmount: 0.5 });
    });

    it.each([
      ['deposit', PRICE, 'exchange', { priceAtTransaction: null }],
      ['deposit', TOTAL, 'exchange', { priceAtTransaction: null }],
      ['exchange', 'Cantidad recibida', 'deposit', { toAmount: null }],
    ] as const)(
      'do not count when another type hides them: %s, %s',
      async (transactionType, label, otherType, sent) => {
        await edit({ transactionType });
        type(label, '1.34,56');
        // The list of Radix keeps a native one for the browser's autofill.
        const types = document.querySelector('select');
        fireEvent.change(types as HTMLElement, {
          target: { value: otherType },
        });
        expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
        expect(await save()).toMatchObject(sent);
      },
    );

    it('give the price from a total in euros', async () => {
      await edit();
      act(() => field(TOTAL).focus());
      type(TOTAL, '1.500');
      expect(field(PRICE)).toHaveValue('750');
      type(TOTAL, '1.500,75');
      expect(field(PRICE)).toHaveValue('750,375');
      act(() => field(TOTAL).blur());
      expect(field(TOTAL)).toHaveValue('1500,75');

      const sent = await save();
      expect(sent).toMatchObject({ amount: 2, priceAtTransaction: 750.375 });
      expect(sent).not.toHaveProperty('total');
    });

    it('keep a total that cannot be read on the screen', async () => {
      await edit({ priceAtTransaction: 5 });
      act(() => field(TOTAL).focus());
      type(TOTAL, '1.2345');
      act(() => field(TOTAL).blur());
      expect(field(TOTAL)).toHaveValue('1.2345');
      expect(field(PRICE)).toHaveValue('5');
    });

    it('warn about a price as it is read', async () => {
      jest
        .mocked(getCryptoMarketPrices)
        .mockResolvedValueOnce([
          { symbol: 'ETH', priceKnown: true, priceEur: 2000 },
        ] as Awaited<ReturnType<typeof getCryptoMarketPrices>>);
      await edit();
      type(PRICE, '1.000,5');
      expect(
        screen.getByText(/El precio difiere un 50% del mercado actual/),
      ).toBeInTheDocument();
    });
  });

  describe('the sign-in', () => {
    afterEach(() => {
      mockSession = SIGNED_IN;
    });

    async function save() {
      const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
      update.mockResolvedValue(deposit);
      render(<CryptoTransactionForm transaction={deposit} />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
      });
      const said = alert.mock.lastCall?.[0];
      alert.mockRestore();
      return said;
    }

    it('may still be unknown: the server knows it', async () => {
      mockSession = { status: 'loading' };
      expect(await save()).toBeUndefined();
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('is asked for when nobody is signed in', async () => {
      mockSession = { status: 'unauthenticated', data: null };
      expect(await save()).toBe('Debes iniciar sesión');
      expect(update).not.toHaveBeenCalled();
    });
  });

  describe('the save button on its own page', () => {
    async function save() {
      render(<CryptoTransactionForm transaction={deposit} />);
      const button = screen.getByRole('button', { name: 'Actualizar' });
      expect(button.querySelector('kbd')).toBeInTheDocument();
      fireEvent.click(button);
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      // Let the answer of the save arrive.
      await act(async () => {});
      return button;
    }

    it('stays off after a good save, until the next page is there', async () => {
      update.mockResolvedValueOnce(deposit);
      const button = await save();

      expect(button).toBeDisabled();
      expect(button.querySelector('kbd')).not.toBeInTheDocument();
      fireEvent.click(button);
      await act(async () => {});
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('counts once when it is pressed again while the fields are checked', async () => {
      update.mockResolvedValue(deposit);
      render(<CryptoTransactionForm transaction={deposit} />);
      const button = screen.getByRole('button', { name: 'Actualizar' });
      fireEvent.click(button);
      fireEvent.click(button);

      await waitFor(() => expect(update).toHaveBeenCalled());
      await act(async () => {});
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('comes back after a failed save', async () => {
      const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
      const log = jest.spyOn(console, 'error').mockImplementation(() => {});
      update.mockResolvedValueOnce(null);
      const button = await save();

      expect(alert).toHaveBeenCalledWith('Error al guardar la transacción');
      expect(button).toBeEnabled();
      expect(button).toHaveTextContent('Actualizar');
      alert.mockRestore();
      log.mockRestore();
    });
  });
});
