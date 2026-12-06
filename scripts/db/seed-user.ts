/**
 * Who the seed data belongs to.
 *
 * The dev Credentials provider puts the `id` of the matching DEV_CREDENTIALS
 * entry into the session (app/api/auth/[...nextauth]/route.ts), and every
 * query filters on that id. Seeding the same id is what makes the data show
 * up after a local sign-in. The email matters too: sign-in looks the user up
 * by email and creates a second users row with a random id if none matches.
 */
export interface SeedUser {
  id: string;
  name: string;
  email: string;
}

/** The test user CI signs in as (.github/workflows/ci.yml). */
export const DEFAULT_SEED_USER: SeedUser = {
  id: 'f7a8b9c0-1e2f-3d45-6a7b-1234567890cd',
  name: 'Test User',
  email: 'test@example.com',
};

/**
 * The first entry of DEV_CREDENTIALS that the sign-in would accept (the same
 * shape check as loadDevCredentials), or the CI test user when there is none.
 */
export function resolveSeedUser(devCredentials: string | undefined): SeedUser {
  if (!devCredentials) return DEFAULT_SEED_USER;
  let parsed: unknown;
  try {
    parsed = JSON.parse(devCredentials);
  } catch {
    return DEFAULT_SEED_USER;
  }
  if (!Array.isArray(parsed)) return DEFAULT_SEED_USER;
  const first = parsed.find(
    (u): u is SeedUser =>
      typeof u === 'object' &&
      u !== null &&
      typeof u.id === 'string' &&
      typeof u.name === 'string' &&
      typeof u.email === 'string' &&
      typeof u.password === 'string',
  );
  return first
    ? { id: first.id, name: first.name, email: first.email }
    : DEFAULT_SEED_USER;
}
