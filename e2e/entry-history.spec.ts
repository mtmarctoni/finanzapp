import { randomBytes, randomUUID } from 'node:crypto';

import { expect, type Locator, type Page, test } from '@playwright/test';
import { createClient } from '@vercel/postgres';

import { configureLocalDatabase } from '@/lib/db-local';

import { signInAsTestUser } from './utils/auth';
import { fillIn, openWithN } from './utils/quick-add';

/**
 * The row "Historial" in the window of a record. An entry from outside is put
 * in place with its line, exactly as the app stores both. CI and a local run
 * both give the test process the same database URL as the app.
 *
 * Keep this file free of click, check, hover and tap, so that it also runs in
 * WebKit on a Mac: only keys and focus().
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

/** Marks the only record of a search, also on a phone. */
async function markRecord(page: Page, que: string) {
  await page.goto(`/records?search=${encodeURIComponent(que)}`);
  await expect(async () => {
    await page.keyboard.press('ArrowDown'); // pressed again until the page listens
    await expect(
      page.locator('[data-shortcut-row]:focus-within').filter({ hasText: que }),
    ).toHaveCount(1, { timeout: 1000 });
  }).toPass();
}

async function openRecord(page: Page, que: string) {
  await markRecord(page, que);
  await page.keyboard.press('Enter');
  const record = page.getByRole('dialog', { name: que });
  await expect(record).toBeVisible();
  return record;
}

const historyRow = (record: Locator) =>
  record.getByRole('button', { name: /^Historial/ });

/** Opens the list from the keyboard. "Historial" is the first stop. */
async function openHistory(page: Page, record: Locator, summary: string) {
  const row = historyRow(record);
  await expect(row).toHaveText(`Historial${summary}`);
  await page.keyboard.press('Tab');
  await expect(row).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
}

test.describe('The history of an entry', () => {
  test.skip(!DB_URL, 'needs the database URL the app uses');

  let que: string;
  let userId: string;

  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
    const session = (await (
      await page.request.get('/api/auth/session')
    ).json()) as { user: { id: string } };
    userId = session.user.id;
    que = `Historial E2E ${randomBytes(4).toString('hex')}`;
  });

  test.afterEach(async () => {
    await withDb(async (client) => {
      await client.query(
        `DELETE FROM entry_changes WHERE entry_id IN (
           SELECT id FROM finance_entries WHERE user_id = $1 AND que = $2)`,
        [userId, que],
      );
      await client.query(
        'DELETE FROM finance_entries WHERE user_id = $1 AND que = $2',
        [userId, que],
      );
    });
  });

  /** An entry with the line that says how it came in. */
  async function insertEntry(line: {
    origen: string;
    via: string;
    name: string | null;
  }) {
    const id = randomUUID();
    await withDb(async (client) => {
      await client.query(
        `INSERT INTO finance_entries (
           id, fecha, tipo, accion, que, plataforma_pago, cantidad,
           detalle2, quien, user_id, content_hash, origen
         ) VALUES ($1, NOW(), 'Comida', 'Gasto', $2, 'Revolut', 12.34,
           $2, 'Yo', $3, $4, $5)`,
        [id, que, userId, randomBytes(32).toString('hex'), line.origen],
      );
      await client.query(
        `INSERT INTO entry_changes (
           user_id, entry_id, action, via, actor_name, after
         ) SELECT user_id, id, 'created', $2, $3, to_jsonb(f) - 'updated_at'
             FROM finance_entries f WHERE id = $1`,
        [id, line.via, line.name],
      );
    });
  }

  test('says who created and who changed an entry', async ({ page }) => {
    const newPayment = `Pago E2E ${randomBytes(4).toString('hex')}`;
    await page.goto('/records');
    const sheet = await openWithN(page);
    await fillIn(page, '12,5', que);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(sheet).toBeHidden();
    const saved = page.getByRole('row').filter({ hasText: que });
    await expect(saved).toHaveCount(1); // the list has loaded again

    await markRecord(page, que);
    await page.keyboard.press('e');
    await page.waitForURL(/\/edit\//);
    await expect(
      page.getByRole('button', { name: 'Actualizar' }),
    ).toBeEnabled();
    const payment = page.getByRole('combobox', { name: 'Plataforma de pago' });
    const oldPayment = (await payment.innerText()).trim();
    await payment.focus();
    await page.keyboard.type(newPayment);
    await expect(page.getByRole('option', { name: newPayment })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(payment).toHaveText(newPayment);
    await page.keyboard.press('ControlOrMeta+Enter');
    await page.waitForURL(/\/records/);
    await expect(saved).toContainText(newPayment);

    const record = await openRecord(page, que);
    await openHistory(page, record, 'Tú · 1 cambio');
    await expect(record.getByText('Tú lo creaste')).toBeVisible();
    await expect(record.getByText('Tú lo cambiaste')).toBeVisible();
    await expect(
      record.getByText(`Plataforma de pago: ${oldPayment} → ${newPayment}`),
    ).toBeVisible();
  });

  test('says that the owner confirmed an entry', async ({ page }) => {
    await insertEntry({
      origen: 'captura_revisar',
      via: 'capture',
      name: 'iPhone',
    });
    await page.goto('/records/captures');
    const confirm = page.getByRole('button', { name: `Confirmar ${que}` });
    await confirm.focus();
    await page.keyboard.press('Enter');
    await expect(confirm).toHaveCount(0);

    const record = await openRecord(page, que);
    await openHistory(page, record, 'iPhone');
    await expect(record.getByText('Llegó como captura (iPhone)')).toBeVisible();
    await expect(record.getByText('Tú lo confirmaste')).toBeVisible();
  });

  test('keeps the buttons in place while the history loads', async ({
    page,
  }) => {
    await insertEntry({ origen: 'manual', via: 'app', name: null });
    let gate = Promise.withResolvers<'answer' | 'fail'>();
    await page.route('**/api/entries/*/history', async (route) => {
      if ((await gate.promise) === 'fail') await route.fulfill({ status: 500 });
      else await route.continue();
    });

    for (const [result, text] of [
      ['answer', 'Tú'],
      ['fail', 'No se pudo cargar'],
    ] as const) {
      gate = Promise.withResolvers();
      const record = await openRecord(page, que);
      const edit = record.getByRole('button', { name: /^Editar/ });
      // The window has come to rest.
      await record.evaluate(async (window) => {
        await Promise.all(
          window.getAnimations().map(async ({ finished }) => await finished),
        );
      });
      await expect(historyRow(record)).toHaveText('Historial');
      const place = await edit.boundingBox();
      gate.resolve(result);
      await expect(historyRow(record)).toHaveText(`Historial${text}`);
      expect(await edit.boundingBox()).toEqual(place);
    }

    // Pressed, the row that failed tries again.
    gate = Promise.withResolvers();
    gate.resolve('answer');
    const row = historyRow(page.getByRole('dialog', { name: que }));
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(row).toHaveText('HistorialTú');
  });

  test('fits on a phone with a very long name', async ({ page }) => {
    const name = 'Agente'.repeat(43).slice(0, 255);
    await page.setViewportSize({ width: 390, height: 844 });
    await insertEntry({ origen: 'agente_revisar:n', via: 'agent', name });
    /** How far an element, or the page, can be scrolled sideways. */
    const sideways = async (element: Locator) =>
      await element.evaluate((el) => el.scrollWidth - el.clientWidth);

    await page.goto('/records/captures');
    // By its role: a hidden copy of the row is there while the page loads.
    const row = page.getByRole('listitem').filter({ hasText: que });
    await expect(row.getByText(`Desde ${name}`)).toBeVisible();
    expect(await sideways(page.locator('html'))).toBeLessThanOrEqual(0);

    const record = await openRecord(page, que);
    expect(await sideways(record)).toBeLessThanOrEqual(0);
    await openHistory(page, record, name);
    await expect(record.getByText(`${name} lo guardó`)).toBeVisible();
    expect(await sideways(record)).toBeLessThanOrEqual(0);
    expect(await sideways(page.locator('html'))).toBeLessThanOrEqual(0);
  });
});
