/** @jest-environment node */

import { revalidatePath } from 'next/cache';

import { confirmCapture, createEntry, updateEntry } from '@/lib/actions';
import {
  insertEntry,
  promoteCapture,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';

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
jest.mock('@/lib/server-data', () => ({ ensureCategory: jest.fn() }));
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
  promoteMock.mockResolvedValue(false);
});

describe('createEntry', () => {
  it('persists the entry as before', async () => {
    await createEntry(RECEIPT);
    expect(insertMock).toHaveBeenCalledWith(RECEIPT, 'user-1');
    expect(revalidateMock).toHaveBeenCalledWith('/');
  });

  // The unique index is the last line of defence against a double save.
  it('treats a unique violation as an already-saved receipt, not a failure', async () => {
    insertMock.mockRejectedValue(
      Object.assign(new Error('duplicate key value'), { code: '23505' }),
    );

    await expect(createEntry(RECEIPT)).resolves.toBeUndefined();

    expect(revalidateMock).toHaveBeenCalledWith('/');
  });

  it('reports any other failed save', async () => {
    insertMock.mockRejectedValue(new Error('db down'));
    await expect(createEntry(RECEIPT)).rejects.toThrow(
      'Failed to create entry.',
    );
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
  it('saves the edit and marks the capture confirmed', async () => {
    promoteMock.mockResolvedValue(true);
    await updateEntry('e-1', CAPTURE_EDIT);
    expect(updateMock).toHaveBeenCalledWith('e-1', CAPTURE_EDIT, 'user-1');
    expect(promoteMock).toHaveBeenCalledWith('e-1', 'user-1');
  });

  it('keeps the edit when the review bookkeeping fails', async () => {
    promoteMock.mockRejectedValue(new Error('db down'));
    await expect(updateEntry('e-1', CAPTURE_EDIT)).resolves.toBeUndefined();
    expect(updateMock).toHaveBeenCalled();
  });
});

describe('confirmCapture', () => {
  it('confirms a pending capture of the session user', async () => {
    promoteMock.mockResolvedValue(true);
    await expect(confirmCapture('e-1')).resolves.toBe(true);
    expect(promoteMock).toHaveBeenCalledWith('e-1', 'user-1');
    expect(revalidateMock).toHaveBeenCalledWith('/');
  });

  it('says so when there was nothing to confirm (a double tap, or 0 €)', async () => {
    promoteMock.mockResolvedValue(false);
    await expect(confirmCapture('e-1')).resolves.toBe(false);
  });
});
