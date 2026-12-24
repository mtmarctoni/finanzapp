'use server';

/**
 * Server-action surface for the finance domain.
 *
 * This file used to contain ~415 lines of mixed user CRUD, entry
 * mutations, and pagination logic. The implementation has been moved
 * into focused repository modules (`lib/users/repo.ts`,
 * `lib/entries/repo.ts`). This file now provides only the
 * `"use server"` boundary that client components and API routes rely
 * on — its job is to be the small, audited surface that performs the
 * RPC handshake.
 *
 * Exports:
 *   - createUser, getUserByEmail
 *   - createEntry, updateEntry, deleteEntry, deleteManyEntries
 *   - confirmCapture
 *
 * Every entry action resolves the user from the session cookie on the
 * server (`requireSessionUserId`). Server actions are public endpoints, so
 * none of them may accept a user id from the caller. Server-side readers
 * (API routes) call `lib/entries/repo.ts` directly with the id from their
 * own session check.
 */

import { revalidatePath } from 'next/cache';

import {
  deleteEntriesByIds,
  deleteEntryById,
  insertEntry,
  isUniqueViolation,
  promoteCapture,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';
import { ensureCategory } from '@/lib/server-data';
import { requireSessionUserId } from '@/lib/session';
import { findUserByEmail, insertUser } from '@/lib/users/repo';

/**
 * Register a newly written `tipo` in the canonical `categories` table so it
 * becomes selectable in the "categoria" dropdown.
 *
 * Deliberately best-effort: the record has already been saved, and failing the
 * whole request because the category index could not be updated would lose the
 * user's actual work. A failure only means the category will be missing from
 * the dropdown until the next successful write.
 */
async function provisionCategory(userId: string, tipo: string | undefined) {
  if (!tipo?.trim()) return;
  try {
    await ensureCategory(userId, tipo);
  } catch (error) {
    console.error('Failed to provision category:', error);
  }
}

export async function createUser(formData: { name: string; email: string }) {
  try {
    await insertUser(formData);
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to create user.', { cause: error });
  }
  revalidatePath('/');
}

export async function getUserByEmail(email: string) {
  try {
    return await findUserByEmail(email);
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to get user.', { cause: error });
  }
}

export async function createEntry(formData: EntryInput) {
  const userId = await requireSessionUserId();
  try {
    await insertEntry(formData, userId);
    await provisionCategory(userId, formData.tipo);
  } catch (error) {
    // The unique partial index on `(user_id, content_hash)` is the last line
    // of defence against a double save: two tabs opened from the same
    // `/new?rcpt=1&content_hash=…` URL, or a retry after a dropped response.
    // The entry the user just reviewed *is* in the ledger, so this is a
    // success, not a failure — throwing would turn a saved receipt into a
    // dead end, and the form's submit handler has no error UI, so the user
    // would just see nothing happen.
    if (isUniqueViolation(error)) {
      console.warn('Duplicate receipt save ignored:', error);
      revalidatePath('/');
      return;
    }
    console.error('Database Error:', error);
    throw new Error('Failed to create entry.', { cause: error });
  }

  revalidatePath('/');
}

export async function updateEntry(entryId: string, formData: EntryInput) {
  const userId = await requireSessionUserId();
  try {
    await updateEntryById(entryId, formData, userId);
    await provisionCategory(userId, formData.tipo);
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to update entry.', { cause: error });
  }

  // Editing a capture that waits for the owner is the owner reviewing it: it
  // stops waiting. Best-effort: the edit is saved either way.
  try {
    await promoteCapture(entryId, userId);
  } catch (error) {
    console.error('Capture review error:', error);
  }
  revalidatePath('/');
}

/**
 * One-tap confirmation of a capture waiting for the owner: the entry is right
 * as saved. One saved with 0 € is refused: its euros have to be entered
 * through the edit form first.
 *
 * Returns whether the capture was confirmed.
 */
export async function confirmCapture(entryId: string): Promise<boolean> {
  const userId = await requireSessionUserId();
  const confirmed = await promoteCapture(entryId, userId);
  revalidatePath('/');
  return confirmed;
}

export async function deleteEntry(formData: FormData) {
  const userId = await requireSessionUserId();
  const entryIdField = formData.get('entryId');
  const entryId = typeof entryIdField === 'string' ? entryIdField : '';
  if (!entryId) return;
  await deleteEntryById(entryId, userId);
  revalidatePath('/');
}

export async function deleteManyEntries(formData: FormData) {
  const userId = await requireSessionUserId();
  const idsField = formData.get('ids');
  const raw = typeof idsField === 'string' ? idsField : '';
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) return;
  await deleteEntriesByIds(ids, userId);
  revalidatePath('/');
}
