import { fireEvent, render, screen } from '@testing-library/react';

import { FinanceForm } from '@/components/finance-form';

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

beforeEach(() => {
  global.fetch = jest.fn(async () => ({ ok: false })) as never;
});

const RECEIPT = {
  fecha: '2026-09-20',
  cantidad: 12.5,
  que: 'Mercadona',
  rcpt: '1',
  comercio: 'Mercadona',
  confianza: 0.9,
};

describe('FinanceForm receipt warning', () => {
  it('shows nothing for a clean read', () => {
    render(<FinanceForm parsedData={{ ...RECEIPT, needs_review: [] }} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    ['confianza', /no estaba segura del importe/],
    ['moneda', /no está en euros/],
    ['importes', /dos importes en euros distintos/],
  ] as const)('names the reason %s', (reason, text) => {
    render(<FinanceForm parsedData={{ ...RECEIPT, needs_review: [reason] }} />);
    const lines = screen.getAllByRole('status');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent(text);
  });

  it('never blames the amount reading for a currency question', () => {
    render(
      <FinanceForm parsedData={{ ...RECEIPT, needs_review: ['moneda'] }} />,
    );
    expect(screen.queryByText(/no estaba segura/)).not.toBeInTheDocument();
  });
});

it('keeps a correction when the page renders again', () => {
  // Another record was saved in the window over this page. The page then reads
  // its address again: the same answer, in a new object.
  const { rerender } = render(<FinanceForm parsedData={{ ...RECEIPT }} />);
  const amount = screen.getByLabelText('Cantidad');
  expect(amount).toHaveValue('12,5');
  fireEvent.change(amount, { target: { value: '21,50' } });
  rerender(<FinanceForm parsedData={{ ...RECEIPT }} />);
  expect(amount).toHaveValue('21,50');
});
