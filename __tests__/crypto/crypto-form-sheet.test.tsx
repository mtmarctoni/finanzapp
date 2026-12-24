import { act, render, screen } from '@testing-library/react';

import {
  CryptoFormSheet,
  openCryptoForm,
} from '@/components/crypto/crypto-form-sheet';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'test-user' } } }),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), back: jest.fn() }),
}));
jest.mock('@/lib/crypto-data', () => ({
  getCryptoOptions: jest.fn().mockResolvedValue({
    cryptoSymbols: ['BTC'],
    wallets: [],
    transactionTypes: [{ value: 'deposit', label: 'Depósito' }],
  }),
  getCryptoMarketPrices: jest.fn().mockResolvedValue([]),
}));

it('starts in Fecha', async () => {
  render(<CryptoFormSheet />);
  await act(async () => openCryptoForm());

  expect(screen.getByLabelText('Fecha')).toHaveFocus();
});
