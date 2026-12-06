/**
 * @jest-environment node
 */
import { DEFAULT_SEED_USER, resolveSeedUser } from '../../scripts/db/seed-user';

describe('resolveSeedUser', () => {
  it('uses the first DEV_CREDENTIALS entry the sign-in would accept', () => {
    expect(
      resolveSeedUser(
        JSON.stringify([
          { id: 'no-password', email: 'a@example.com', name: 'A' },
          {
            id: 'dev-1',
            email: 'dev@example.com',
            password: 'secret',
            name: 'Dev User',
          },
        ]),
      ),
    ).toEqual({ id: 'dev-1', email: 'dev@example.com', name: 'Dev User' });
  });

  it.each([undefined, '', 'not json', '{}', '[]'])(
    'falls back to the CI test user for %p',
    (raw) => {
      expect(resolveSeedUser(raw)).toEqual(DEFAULT_SEED_USER);
    },
  );
});
