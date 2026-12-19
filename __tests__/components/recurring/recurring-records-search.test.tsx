import { fireEvent, render, screen } from '@testing-library/react';

import RecurringRecords from '@/components/recurring-records';
import type { RecurringRecord } from '@/types/finance';

jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: jest.fn() }),
}));
jest.mock('@/components/recurring/use-is-wide', () => ({
  useIsWide: () => false,
}));

function record(overrides: Partial<RecurringRecord>): RecurringRecord {
  return {
    id: 'r',
    name: 'Registro',
    accion: 'Gasto',
    tipo: 'Ocio',
    detalle1: '',
    detalle2: '',
    quien: 'Yo',
    amount: 10,
    frequency: 'monthly',
    active: true,
    dia: 1,
    plataforma_pago: 'Tarjeta',
    tags: [],
    cuenta_pagos: false,
    plan_total: null,
    ...overrides,
  } as RecurringRecord;
}

const mockRecords: RecurringRecord[] = [
  record({ id: 'r1', name: 'Café Central', tags: ['Suscripción'] }),
  record({ id: 'r2', name: 'Gimnasio' }),
];

jest.mock('@/components/recurring/use-recurring-records', () => ({
  useRecurringRecords: () => ({
    recurringRecords: mockRecords,
    loading: false,
    addRecord: jest.fn(),
    updateRecord: jest.fn(),
    deleteRecord: jest.fn(),
    generateRecords: jest.fn(),
  }),
}));

function searchFor(text: string) {
  fireEvent.change(screen.getByLabelText('Buscar recurrentes'), {
    target: { value: text },
  });
}

function shown(name: string) {
  return screen.queryByRole('button', { name: `Ver ${name}` }) !== null;
}

describe('recurring records search', () => {
  it('ignores accents and case', () => {
    render(<RecurringRecords />);
    searchFor('cafe');

    expect(shown('Café Central')).toBe(true);
    expect(shown('Gimnasio')).toBe(false);
  });

  it('searches the tag text', () => {
    render(<RecurringRecords />);
    searchFor('suscripcion');

    expect(shown('Café Central')).toBe(true);
    expect(shown('Gimnasio')).toBe(false);
  });

  it('needs every word', () => {
    render(<RecurringRecords />);
    searchFor('gimnasio cafe');

    expect(shown('Café Central')).toBe(false);
    expect(shown('Gimnasio')).toBe(false);
  });
});
