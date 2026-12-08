import { randomBytes } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@vercel/postgres';

import { signInAsTestUser } from './utils/auth';

import { configureLocalDatabase } from '@/lib/db-local';

/**
 * The merchant, a tag and a measured number, from the full form to Registros
 * at iPhone width: the detail sheet shows them, and tapping the tag lands on
 * the list filtered by it. The entry is removed from the database afterwards.
 */

const DB_URL =
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty variable must fall back too
  process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;

const TAG = 'Prueba e2e';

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

/** Opens a combobox by its placeholder, types a new value and keeps it. */
async function pick(page: Page, placeholder: string, value: string) {
  await page.getByText(placeholder, { exact: true }).click();
  await page.getByPlaceholder('Buscar...').last().fill(value);
  await page.keyboard.press('Enter');
}

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

test.describe('Entry fields in Registros', () => {
  test.skip(!DB_URL, 'needs the database URL the app uses');

  let que: string;
  let userId: string;

  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
    const session = (await (
      await page.request.get('/api/auth/session')
    ).json()) as { user: { id: string } };
    userId = session.user.id;
    que = `Campos E2E ${randomBytes(4).toString('hex')}`;
  });

  test.afterEach(async () => {
    await withDb(async (client) => {
      await client.query(
        'DELETE FROM finance_entries WHERE user_id = $1 AND que = $2',
        [userId, que],
      );
    });
  });

  test('shows the merchant, tag and dato, and filters by the tag', async ({
    page,
  }) => {
    await Promise.all([
      page.waitForResponse('/api/options'),
      page.goto('/new'),
    ]);

    await page.getByLabel('Cantidad').fill('12.5');
    await page.getByRole('radio', { name: 'Gasto' }).click();
    await pick(page, 'Seleccionar categoría...', 'Tipo E2E');
    await pick(page, 'Seleccionar qué...', que);
    await pick(page, 'Seleccionar plataforma...', 'Plataforma E2E');
    await pick(page, 'Seleccionar comercio...', 'Vorwerk');

    const tags = page.getByRole('textbox', { name: 'Etiquetas' });
    await tags.fill(TAG);
    await tags.press('Enter');

    await page.getByRole('button', { name: 'Añadir dato' }).click();
    await page.getByLabel('Dato', { exact: true }).fill('172');
    await pick(page, 'Unidad', 'km');

    await page.getByRole('button', { name: 'Guardar' }).click();
    await page.waitForURL(/\/records/, { timeout: 30000 });

    await page.getByRole('button', { name: new RegExp(que) }).click();
    const sheet = page.getByRole('dialog');
    const value = (label: string) =>
      sheet.locator('dt', { hasText: label }).locator('xpath=../dd');
    await expect(value('Comercio')).toHaveText('Vorwerk');
    await expect(value('Dato')).toHaveText('172 km');
    const tagLink = value('Etiquetas').getByRole('link', { name: TAG });
    await expect(tagLink).toBeVisible();

    await tagLink.click();
    await expect(page).toHaveURL(`/records?tag=${encodeURIComponent(TAG)}`);
    await expect(sheet).toBeHidden();
    const removeTag = page.getByRole('button', {
      name: 'Quitar filtro de etiqueta',
    });
    await expect(removeTag).toBeVisible();
    await expect(
      page.getByRole('button', { name: new RegExp(que) }),
    ).toBeVisible();

    // Nothing may overflow sideways at phone width.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await removeTag.click();
    await expect(page).not.toHaveURL(/[?&]tag=/);
    await expect(page).toHaveURL(/[?&]page=1/);
    await expect(removeTag).toBeHidden();
  });
});
