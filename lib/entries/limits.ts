/** Limits that a capture and an entry saved by an agent share. */

/**
 * Both are saved right after paying. A date further back than this is more
 * likely a misread than a real old movement, so it is kept but flagged.
 */
export const MAX_AGE_DAYS = 60;

/** Above this a payment is unusual enough to need a look. */
export const LARGE_EUROS = 1000;

/**
 * Hard cap: an amount above this is a mistake (a reference number, an account
 * balance), not a payment, and nothing is saved.
 */
export const MAX_EUROS = 50_000;
