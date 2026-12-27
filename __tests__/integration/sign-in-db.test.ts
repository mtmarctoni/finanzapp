/**
 * @jest-environment node
 */
/**
 * The development sign-in on a real Postgres (see real-database.ts).
 */
import { randomUUID } from 'node:crypto';

import type { Account } from 'next-auth';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { withClient } from '@/lib/db';
import { findEntries, insertEntry } from '@/lib/entries/repo';

import { describeDb } from './real-database';

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

const USER = `sign-in-it-${randomUUID()}`;
const ALLOWED = process.env.ALLOWED_USERS;

describeDb('the development sign-in', [], () => {
  afterEach(async () => {
    process.env.ALLOWED_USERS = ALLOWED;
    await withClient(async (client) => {
      for (const [table, column] of [
        ['finance_entries', 'user_id'],
        ['entry_changes', 'user_id'],
        ['users', 'email'],
      ]) {
        await client.query(`DELETE FROM ${table} WHERE ${column} LIKE $1`, [
          `${USER}%`,
        ]);
      }
    });
  });

  it('stores the user with the id of the session, so an entry can belong to them', async () => {
    process.env.ALLOWED_USERS = 'Prueba';
    const signIn = async () =>
      await authOptions.callbacks?.signIn?.({
        user: { id: USER, name: 'Prueba', email: `${USER}@example.com` },
        account: { provider: 'credentials' } as Account,
      });
    expect(await signIn()).toBe(true);
    expect(await signIn()).toBe(true);

    await insertEntry(
      {
        fecha: '2026-12-08T10:00:00.000Z',
        tipo: 'Transporte',
        accion: 'Gasto',
        que: 'Gasolina',
        plataforma_pago: 'Revolut',
        cantidad: 40,
      },
      USER,
      { via: 'app' },
    );
    expect((await findEntries({ page: 1, itemsPerPage: 10 }, USER)).total).toBe(
      1,
    );
  });
});
