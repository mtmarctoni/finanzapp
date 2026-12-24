import { randomBytes, randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import { createClient } from '@vercel/postgres';

import { configureLocalDatabase } from '@/lib/db-local';

import { signInAsTestUser } from './utils/auth';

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
  let shop: string;
  let userId: string;
  const created: string[] = [];

  /** A capture as `/api/v1/captures` stores one waiting for review. */
  async function insertCapture(values: {
    comercio: string;
    cantidad: number;
    nota?: string;
    origen: string;
  }): Promise<string> {
    const entryId = randomUUID();
    created.push(entryId);
    await withDb(async (client) => {
      await client.query(
        `INSERT INTO finance_entries (
           id, fecha, tipo, accion, que, plataforma_pago, cantidad,
           detalle1, detalle2, quien, user_id, content_hash, origen, confianza
         ) VALUES ($1, NOW(), 'Comida', 'Gasto', 'Supermercado', 'Revolut',
           $2, $3, $4, 'Yo', $5, $6, $7, 0.55)`,
        [
          entryId,
          values.cantidad,
          values.nota ?? null,
          values.comercio,
          userId,
          randomBytes(32).toString('hex'),
          values.origen,
        ],
      );
    });
    return entryId;
  }

  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
    const session = (await (
      await page.request.get('/api/auth/session')
    ).json()) as { user: { id: string } };
    userId = session.user.id;

    shop = `Captura E2E ${randomBytes(4).toString('hex')}`;
    // Low confidence and a possible duplicate.
    id = await insertCapture({
      comercio: shop,
      cantidad: 12.34,
      origen: 'captura_revisar:cd',
    });
  });

  test.afterEach(async () => {
    await withDb(async (client) => {
      await client.query('DELETE FROM finance_entries WHERE id = ANY($1)', [
        created.splice(0),
      ]);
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
    await expect(pending.getByText(shop)).toBeVisible();
    // Each stored reason, in plain Spanish, on this capture's own row:
    // other pending captures may carry the same reasons.
    const row = pending.getByRole('listitem').filter({ hasText: shop });
    // How it is filed, under the shop, and all of it: the owner checks the
    // platform before confirming, so it must not be cut off.
    const filed = row.getByText('Comida · Supermercado · Revolut');
    await expect(filed).toBeVisible();
    expect(
      await filed.evaluate((line) => line.scrollWidth - line.clientWidth),
    ).toBeLessThanOrEqual(0);
    await expect(row.getByText('Lectura poco segura')).toBeVisible();
    await expect(row.getByText('Posible duplicado')).toBeVisible();

    // Nothing may overflow sideways at phone width.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await pending.getByRole('button', { name: `Confirmar ${shop}` }).click();

    const recent = page.locator('section', {
      has: page.getByRole('heading', { name: 'Recientes' }),
    });
    await expect(recent.getByText(shop)).toBeVisible();
    await expect(pending.getByText(shop)).toHaveCount(0);

    await recent.getByRole('button', { name: `Eliminar ${shop}` }).click();
    await page
      .getByRole('alertdialog', { name: `¿Eliminar ${shop}?` })
      .getByRole('button', { name: 'Eliminar' })
      .click();
    await expect(page.getByText(shop)).toHaveCount(0);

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

  test('a capture with nothing to check waits too, without a warning', async ({
    page,
  }) => {
    const plain = `Tienda E2E ${randomBytes(4).toString('hex')}`;
    const plainId = await insertCapture({
      comercio: plain,
      cantidad: 5,
      origen: 'captura_revisar',
    });

    await page.goto('/records/captures');
    const row = page
      .locator('section', {
        has: page.getByRole('heading', { name: 'Por revisar' }),
      })
      .getByRole('listitem')
      .filter({ hasText: plain });
    await expect(row).toBeVisible();
    await expect(row.getByText(/Por revisar|Confianza/)).toHaveCount(0);

    await row.getByRole('button', { name: `Confirmar ${plain}` }).click();
    const recent = page.locator('section', {
      has: page.getByRole('heading', { name: 'Recientes' }),
    });
    await expect(recent.getByText(plain)).toBeVisible();
    const stored = await withDb(
      async (client) =>
        (
          await client.query(
            'SELECT origen FROM finance_entries WHERE id = $1',
            [plainId],
          )
        ).rows,
    );
    expect(stored).toEqual([{ origen: 'captura' }]);
  });

  test('edit opens the existing form and returns to the list', async ({
    page,
  }) => {
    await page.goto('/records/captures');
    await page.getByRole('link', { name: `Editar ${shop}` }).click();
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
    await expect(recent.getByText(shop)).toBeVisible();
  });

  test('a capture without euros shows its real amount and confirms only after an edit', async ({
    page,
  }) => {
    const yen = `Yen E2E ${randomBytes(4).toString('hex')}`;
    const yenId = await insertCapture({
      comercio: yen,
      cantidad: 0,
      nota: 'Importe original: 1.500,00 JPY',
      origen: 'captura_revisar:m',
    });

    await page.goto('/records/captures');
    const pending = page.locator('section', {
      has: page.getByRole('heading', { name: 'Por revisar' }),
    });
    const row = pending.getByRole('listitem').filter({ hasText: yen });
    await expect(row.getByText('1.500,00 JPY')).toBeVisible();
    await expect(row.getByText('Falta el importe en euros')).toBeVisible();
    await expect(row.getByText(/Se guardó sin importe en euros/)).toBeVisible();
    await expect(
      row.getByRole('button', { name: `Confirmar ${yen}` }),
    ).toBeDisabled();

    await row.getByRole('link', { name: `Editar ${yen}` }).click();
    await expect(page).toHaveURL(
      new RegExp(`/edit/${yenId}\\?volver=capturas$`),
    );
    await page.locator('input[name="cantidad"]').fill('9.3');
    await page.getByRole('button', { name: /Guardar|Actualizar/ }).click();
    await expect(page).toHaveURL(/\/records\/captures$/);

    const recent = page.locator('section', {
      has: page.getByRole('heading', { name: 'Recientes' }),
    });
    await expect(recent.getByText(yen)).toBeVisible();
    const stored = await withDb(
      async (client) =>
        (
          await client.query(
            'SELECT cantidad, origen FROM finance_entries WHERE id = $1',
            [yenId],
          )
        ).rows,
    );
    expect(stored).toEqual([{ cantidad: '9.3', origen: 'captura' }]);
  });
});
