import { z } from 'zod';

import { billsTotal, MAX_BILLS } from './bills';

const howMany = z.int().min(0).max(MAX_BILLS);

/** What a request may hold. No amount: that is the sum of the bills. */
export const CreateSafeboxMovementSchema = z
  .object({
    id: z.uuid(),
    movementType: z.enum(['deposit', 'withdrawal', 'count']),
    // Strict: a value that the app does not know must not get lost in silence.
    bills: z.strictObject({
      500: howMany,
      200: howMany,
      100: howMany,
      50: howMany,
    }),
    note: z
      .string()
      .trim()
      .max(255, 'note must be at most 255 characters')
      .optional()
      .nullable(),
    movementDate: z.iso
      .datetime({ error: 'movementDate must be a valid ISO 8601 datetime' })
      .refine(
        (date) => Date.parse(date) <= Date.now(),
        'movementDate must not be in the future',
      )
      .optional(),
  })
  .refine(
    ({ movementType, bills }) =>
      movementType === 'count' || billsTotal(bills) > 0,
    { path: ['bills'], error: 'a movement needs at least one bill' },
  )
  .refine(
    ({ movementType, movementDate }) =>
      movementType !== 'count' || movementDate === undefined,
    { path: ['movementDate'], error: 'a count is always now' },
  );
