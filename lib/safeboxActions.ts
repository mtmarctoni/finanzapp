/**
 * Server-side facade for the safebox domain.
 *
 * Mirrors `lib/cryptoActions.ts`: only API routes import this file, every
 * function takes the user from a `session` argument resolved with
 * `getServerSession`, and client components talk to the `/api/safebox/*`
 * routes via `lib/safebox-data.ts`.
 */

import {
  type DeleteMovementResult,
  type InsertMovementResult,
  deleteMovement,
  insertMovement,
  readSafebox,
} from '@/lib/safebox/movements';
import type { NewSafeboxMovement, SafeboxState } from '@/types/finance';

export async function getSafebox(session: {
  user: { id: string };
}): Promise<SafeboxState> {
  return await readSafebox(session.user.id);
}

export async function createSafeboxMovement(
  input: NewSafeboxMovement,
  session: { user: { id: string } },
): Promise<InsertMovementResult> {
  return await insertMovement(input, session.user.id);
}

export async function deleteSafeboxMovement(
  id: string,
  session: { user: { id: string } },
): Promise<DeleteMovementResult> {
  return await deleteMovement(id, session.user.id);
}
