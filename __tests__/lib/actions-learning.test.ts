/** @jest-environment node */

import { revalidatePath } from 'next/cache';

import { confirmCapture, createEntry, updateEntry } from '@/lib/actions';
import {
  insertEntry,
  promoteCapture,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';
import { applyMerchantConfirmation } from '@/lib/merchants/repo';

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/lib/entries/repo', () => ({
  insertEntry: jest.fn(),
  // The real predicate, not a `jest.fn()`: this suite is what decides whether
  // a duplicate save is swallowed, so stubbing the decision would make the
  // duplicate tests assert nothing. Every other export of the module is mocked
  // away, so this has to be a faithful copy of the implementation.
  isUniqueViolation: (error: unknown) =>
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505',
  updateEntryById: jest.fn(),
  promoteCapture: jest.fn(),
  deleteEntryById: jest.fn(),
  deleteEntriesByIds: jest.fn(),
  exportEntries: jest.fn(),
  findEntries: jest.fn(),
}));
jest.mock('@/lib/users/repo', () => ({
  findUserByEmail: jest.fn(),
  insertUser: jest.fn(),
}));
jest.mock('@/lib/merchants/repo', () => ({
  applyMerchantConfirmation: jest.fn(),
}));
jest.mock('@/lib/session', () => ({
  requireSessionUserId: jest.fn(async () => 'user-1'),
}));

const insertMock = insertEntry as jest.MockedFunction<typeof insertEntry>;
const promoteMock = promoteCapture as jest.MockedFunction<
  typeof promoteCapture
>;
const updateMock = updateEntryById as jest.MockedFunction<
  typeof updateEntryById
>;
const learningMock = applyMerchantConfirmation as jest.MockedFunction<
  typeof applyMerchantConfirmation
>;
const revalidateMock = revalidatePath as jest.MockedFunction<
  typeof revalidatePath
>;

const RECEIPT: EntryInput = {
  fecha: '2026-09-20T12:00:00.000Z',
  tipo: 'Limpieza',
  accion: 'Gasto',
  que: 'Mercadona',
  plataforma_pago: 'Visa',
  cantidad: 43.2,
  origen: 'receipt',
  content_hash: 'a'.repeat(64),
  merchant_id: 'm-1',
  confianza: 0.92,
};

beforeEach(() => {
  jest.clearAllMocks();
  insertMock.mockResolvedValue('entry-id');
  learningMock.mockResolvedValue(undefined);
  promoteMock.mockResolvedValue(null);
});

describe('createEntry', () => {
  it('persists the entry as before', async () => {
    await createEntry(RECEIPT);
    expect(insertMock).toHaveBeenCalledWith(RECEIPT, 'user-1');
    expect(revalidateMock).toHaveBeenCalledWith('/');
  });

  // Review Focus #5: the saved category is the authority, not the prefill.
  it('learns the category the user actually saved, not the prefill', async () => {
    await createEntry(RECEIPT, {
      comercio: 'Mercadona',
      categoriaPrefill: 'Supermercado',
    });
    expect(learningMock).toHaveBeenCalledWith({
      userId: 'user-1',
      comercio: 'Mercadona',
      tipo: 'Limpieza',
      plataforma_pago: 'Visa',
    });
  });

  it('does not touch merchant memory for a manual entry', async () => {
    await createEntry(
      { ...RECEIPT, origen: 'manual' },
      {
        comercio: 'Mercadona',
        categoriaPrefill: 'Supermercado',
      },
    );
    expect(learningMock).not.toHaveBeenCalled();
  });

  it('does not touch merchant memory without learning context', async () => {
    await createEntry(RECEIPT);
    expect(learningMock).not.toHaveBeenCalled();
  });

  // The unique index is the last line of defence against a double save.
  it('treats a unique violation as an already-saved receipt, not a failure', async () => {
    insertMock.mockRejectedValue(
      Object.assign(new Error('duplicate key value'), { code: '23505' }),
    );

    await expect(
      createEntry(RECEIPT, {
        comercio: 'Mercadona',
        categoriaPrefill: 'Supermercado',
      }),
    ).resolves.toBeUndefined();

    expect(revalidateMock).toHaveBeenCalledWith('/');
  });

  // Counting the same confirmation twice would inflate `veces_confirmado`,
  // which is exactly the number that marks a merchant as trusted.
  it('does not learn twice when the save was a duplicate', async () => {
    insertMock.mockRejectedValue(
      Object.assign(new Error('duplicate key value'), { code: '23505' }),
    );

    await createEntry(RECEIPT, {
      comercio: 'Mercadona',
      categoriaPrefill: 'Supermercado',
    });

    expect(learningMock).not.toHaveBeenCalled();
  });

  it('keeps the entry even when the learning write fails', async () => {
    learningMock.mockRejectedValue(new Error('learning boom'));
    await expect(
      createEntry(RECEIPT, {
        comercio: 'Mercadona',
        categoriaPrefill: 'Supermercado',
      }),
    ).resolves.toBeUndefined();
    expect(insertMock).toHaveBeenCalled();
  });
});

const CAPTURE_EDIT: EntryInput = {
  fecha: '2026-12-06T13:32:00.000Z',
  tipo: 'Hogar',
  accion: 'Gasto',
  que: 'Mercadona',
  plataforma_pago: 'Revolut',
  cantidad: 43.2,
};

describe('updateEntry on a screenshot capture', () => {
  it('marks the capture reviewed and learns what the owner saved', async () => {
    promoteMock.mockResolvedValue({
      que: 'Mercadona',
      tipo: 'Hogar',
      plataforma_pago: 'Revolut',
    });
    await updateEntry('e-1', CAPTURE_EDIT);
    expect(updateMock).toHaveBeenCalledWith('e-1', CAPTURE_EDIT, 'user-1');
    expect(promoteMock).toHaveBeenCalledWith('e-1', 'user-1');
    expect(learningMock).toHaveBeenCalledWith({
      userId: 'user-1',
      comercio: 'Mercadona',
      tipo: 'Hogar',
      plataforma_pago: 'Revolut',
    });
  });

  it('learns from a capture once, not on every later edit', async () => {
    promoteMock
      .mockResolvedValueOnce({
        que: 'Mercadona',
        tipo: 'Hogar',
        plataforma_pago: 'Revolut',
      })
      // Already reviewed: the repository has nothing left to promote.
      .mockResolvedValue(null);
    await updateEntry('e-1', CAPTURE_EDIT);
    await updateEntry('e-1', CAPTURE_EDIT);
    expect(learningMock).toHaveBeenCalledTimes(1);
  });

  it('does not learn from editing an entry that is not a capture', async () => {
    promoteMock.mockResolvedValue(null);
    await updateEntry('e-1', CAPTURE_EDIT);
    expect(learningMock).not.toHaveBeenCalled();
  });

  it('keeps the edit when the review bookkeeping fails', async () => {
    promoteMock.mockRejectedValue(new Error('db down'));
    await expect(updateEntry('e-1', CAPTURE_EDIT)).resolves.toBeUndefined();
    expect(updateMock).toHaveBeenCalled();
  });
});

describe('confirmCapture', () => {
  it('confirms only a pending capture and learns its stored values', async () => {
    promoteMock.mockResolvedValue({
      que: 'Mercadona',
      tipo: 'Supermercado',
      plataforma_pago: 'Revolut',
    });
    await expect(confirmCapture('e-1')).resolves.toBe(true);
    expect(promoteMock).toHaveBeenCalledWith('e-1', 'user-1');
    expect(learningMock).toHaveBeenCalledWith({
      userId: 'user-1',
      comercio: 'Mercadona',
      tipo: 'Supermercado',
      plataforma_pago: 'Revolut',
    });
    expect(revalidateMock).toHaveBeenCalledWith('/');
  });

  it('does nothing more for an entry that is not pending (a double tap)', async () => {
    promoteMock.mockResolvedValue(null);
    // Already reviewed, or saved with 0 € and refused by the repository.
    await expect(confirmCapture('e-1')).resolves.toBe(false);
    expect(learningMock).not.toHaveBeenCalled();
  });
});
