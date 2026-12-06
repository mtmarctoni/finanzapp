import { randomBytes, randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import { createClient } from '@vercel/postgres';

import { signInAsTestUser } from './utils/auth';

import { configureLocalDatabase } from '@/lib/db-local';

/**
 * The capture review list at iPhone 13 width.
 *
 * A capture is written by `/api/v1/captures` after a real vision model has
 * read a screenshot, which a browser test cannot drive. So the row the owner
 * would review is put in place directly, exactly as the endpoint stores a
 * capture that needs review, and the test covers everything the owner does
 * with it afterwards. CI and a local run both give the test process the same
 * database URL as the app.
 */

const DB_URL =
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty variable must fall back too
  process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;

async function withDb<T>(
  fn: (client: ReturnType<typeof createClient>) => Promise<T>,
): Promise<T> {
  configureLocalDatabase(DB_URL);
  const client = createClient({ connectionString: DB_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test.describe('Capture review list', () => {
  test.skip(!DB_URL, 'needs the database URL the app uses');

  let id: string;
  let que: string;

  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
    const session = (await (
      await page.request.get('/api/auth/session')
    ).json()) as { user: { id: string } };

    id = randomUUID();
    que = `Captura E2E ${randomBytes(4).toString('hex')}`;
    await withDb(async (client) => {
      await client.query(
        `INSERT INTO finance_entries (
           id, fecha, tipo, accion, que, plataforma_pago, cantidad,
           detalle2, quien, user_id, content_hash, origen, confianza
         ) VALUES ($1, NOW(), 'Supermercado', 'Gasto', $2, 'Revolut', 12.34,
           'Sin convertir: 12,34 USD', 'Yo', $3, $4, 'captura_revisar', 0.55)`,
        [id, que, session.user.id, randomBytes(32).toString('hex')],
      );
    });
  });

  test.afterEach(async () => {
    await withDb(async (client) => {
      await client.query('DELETE FROM finance_entries WHERE id = $1', [id]);
    });
  });

  test('shows the pending count, confirms a capture and deletes it', async ({
    page,
  }) => {
    await page.goto('/records');

    // The badge on the Registros tab, where the owner looks first.
    await expect(
      page.getByRole('link', { name: /Registros, \d+ capturas por revisar/ }),
    ).toBeVisible();

    await page
      .getByRole('link', { name: /^Capturas, \d+ por revisar$/ })
      .click();
    await expect(page).toHaveURL(/\/records\/captures$/);
    await expect(page.getByRole('heading', { name: 'Capturas' })).toBeVisible();

    const pending = page.locator('section', {
      has: page.getByRole('heading', { name: 'Por revisar' }),
    });
    await expect(pending.getByText(que)).toBeVisible();
    await expect(pending.getByText('Sin convertir: 12,34 USD')).toBeVisible();

    // Nothing may overflow sideways at phone width.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await pending.getByRole('button', { name: `Confirmar ${que}` }).click();

    const recent = page.locator('section', {
      has: page.getByRole('heading', { name: 'Recientes' }),
    });
    await expect(recent.getByText(que)).toBeVisible();
    await expect(pending.getByText(que)).toHaveCount(0);

    await recent.getByRole('button', { name: `Eliminar ${que}` }).click();
    await page
      .getByRole('alertdialog', { name: `¿Eliminar ${que}?` })
      .getByRole('button', { name: 'Eliminar' })
      .click();
    await expect(page.getByText(que)).toHaveCount(0);

    const remaining = await withDb(
      async (client) =>
        (
          await client.query(
            'SELECT origen FROM finance_entries WHERE id = $1',
            [id],
          )
        ).rows,
    );
    expect(remaining).toEqual([]);
  });

  test('edit opens the existing form and returns to the list', async ({
    page,
  }) => {
    await page.goto('/records/captures');
    await page.getByRole('link', { name: `Editar ${que}` }).click();
    await expect(page).toHaveURL(new RegExp(`/edit/${id}\\?volver=capturas$`));
    await expect(
      page.getByRole('heading', { name: 'Editar registro' }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Guardar|Actualizar/ }).click();
    await expect(page).toHaveURL(/\/records\/captures$/);

    // Saving the edit is the review: the capture is no longer pending.
    const recent = page.locator('section', {
      has: page.getByRole('heading', { name: 'Recientes' }),
    });
    await expect(recent.getByText(que)).toBeVisible();
  });
});
