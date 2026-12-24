import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { CryptoTransactionForm } from '@/components/crypto/crypto-transaction-form';
import { updateCryptoTransaction } from '@/lib/crypto-data';
import type { CryptoTransaction } from '@/types/finance';

jest.mock('next-auth/react', () => ({
  useSession: jest.fn(() => ({
    data: { user: { id: 'test-user' } },
    status: 'authenticated',
  })),
  SessionProvider: async ({ children }: { children: React.ReactNode }) =>
    await children,
}));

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
    ],
  }),
  getCryptoMarketPrices: jest.fn().mockResolvedValue([]),
  createCryptoTransaction: jest.fn(),
  updateCryptoTransaction: jest.fn(),
}));

describe('CryptoTransactionForm', () => {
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

  describe('the save button on its own page', () => {
    const update = jest.mocked(updateCryptoTransaction);
    const transaction = {
      id: 't1',
      transactionDate: '2026-01-15T00:00:00.000Z',
      transactionType: 'deposit',
      cryptoSymbol: 'BTC',
      amount: 2,
    } as unknown as CryptoTransaction;

    async function save() {
      render(<CryptoTransactionForm transaction={transaction} />);
      const button = screen.getByRole('button', { name: 'Actualizar' });
      expect(button.querySelector('kbd')).toBeInTheDocument();
      fireEvent.click(button);
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      // Let the answer of the save arrive.
      await act(async () => {});
      return button;
    }

    it('stays off after a good save, until the next page is there', async () => {
      update.mockResolvedValueOnce(transaction);
      const button = await save();

      expect(button).toBeDisabled();
      expect(button.querySelector('kbd')).not.toBeInTheDocument();
      fireEvent.click(button);
      await act(async () => {});
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('counts once when it is pressed again while the fields are checked', async () => {
      update.mockResolvedValue(transaction);
      render(<CryptoTransactionForm transaction={transaction} />);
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
