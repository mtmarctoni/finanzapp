import { act, fireEvent, render, screen } from '@testing-library/react';

import { CryptoSearchFilter } from '@/components/crypto/crypto-search-filter';

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));
const mockGoTo = jest.fn();
jest.mock('@/components/shortcuts/page-change', () => ({
  useGoTo: () => mockGoTo,
}));
jest.mock('@/lib/crypto-data', () => ({
  getCryptoOptions: jest
    .fn()
    .mockResolvedValue({ cryptoSymbols: [], transactionTypes: [] }),
}));

it('marks the search field for the keyboard', async () => {
  await act(async () => {
    render(<CryptoSearchFilter />);
  });

  expect(screen.getByLabelText('Buscar transacciones')).toHaveAttribute(
    'data-shortcut',
    'search',
  );
});

it('marks the page while the result of a search loads', async () => {
  await act(async () => {
    render(<CryptoSearchFilter />);
  });
  const field = screen.getByLabelText('Buscar transacciones');
  fireEvent.change(field, { target: { value: 'ledger' } });
  fireEvent.submit(field);
  expect(mockGoTo.mock.calls).toEqual([
    ['/investment/crypto?search=ledger&page=1'],
  ]);
});
