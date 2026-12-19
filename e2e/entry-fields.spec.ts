import { randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import { createClient } from '@vercel/postgres';

import { configureLocalDatabase } from '@/lib/db-local';

import { signInAsTestUser } from './utils/auth';
import { pick } from './utils/combobox';

/**
 * The merchant, a tag and a measured number, from the full form to Registros
 * at iPhone width: the detail sheet shows them, and tapping the tag lands on
 * the list filtered by it. The tag sheet and the search box find the entry by
 * its tag too, the list row shows the tag, and a tag suggested while typing
 * in the search box becomes a tag filter. The entry is removed afterwards.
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
      name: `Quitar etiqueta ${TAG}`,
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
    const record = page.getByRole('button', { name: new RegExp(que) });

    // The tag sheet: tick the tag and apply.
    await page.getByRole('button', { name: 'Etiquetas', exact: true }).click();
    const tagSheet = page.getByRole('dialog', { name: 'Etiquetas' });
    await tagSheet.getByLabel('Filtrar etiquetas').fill(TAG);
    await tagSheet.getByRole('checkbox', { name: TAG }).click();
    await tagSheet.getByRole('button', { name: 'Aplicar' }).click();
    await expect(tagSheet).toBeHidden();
    await expect
      .poll(() => new URL(page.url()).searchParams.getAll('tag'))
      .toEqual([TAG]);
    await expect(removeTag).toBeVisible();
    await expect(record).toBeVisible();

    // The search box finds the record by the tag text alone.
    await removeTag.click();
    await expect(page).not.toHaveURL(/[?&]tag=/);
    const search = page.getByRole('combobox', { name: 'Buscar registros' });
    await search.fill(TAG.toUpperCase());
    await search.press('Enter');
    await expect
      .poll(() => new URL(page.url()).searchParams.get('search'))
      .toBe(TAG.toUpperCase());
    await expect(record).toBeVisible();
    // The row shows the record's tags without opening it.
    await expect(record.getByText(TAG, { exact: true })).toBeVisible();

    // Typing part of the tag suggests it; picking it keeps the other words
    // as search text and turns the typed word into a tag filter.
    await search.fill('Campos prueb');
    await page
      .getByRole('listbox', { name: 'Etiquetas sugeridas' })
      .getByRole('option', { name: `Etiqueta: ${TAG}` })
      .click();
    await expect
      .poll(() => {
        const params = new URL(page.url()).searchParams;
        return [params.get('search'), params.getAll('tag'), params.get('page')];
      })
      .toEqual(['Campos', [TAG], '1']);
    await expect(search).toHaveValue('Campos');
    await expect(removeTag).toBeVisible();
    await expect(record).toBeVisible();
  });
});
