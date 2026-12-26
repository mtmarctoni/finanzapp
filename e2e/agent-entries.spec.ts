import { randomBytes } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@vercel/postgres';

import { configureLocalDatabase } from '@/lib/db-local';

import { signInAsTestUser } from './utils/auth';

/**
 * An entry from a personal agent, from the key to the confirmation, at
 * iPhone 13 width. The test is the agent: it calls the address with the key
 * that the screen shows. CI and a local run both give the test process the
 * same database URL as the app.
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

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test.describe('Entries from an agent', () => {
  test.skip(!DB_URL, 'needs the database URL the app uses');

  const keyName = 'Agente E2E';
  let shop: string;
  let userId: string;

  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
    const session = (await (
      await page.request.get('/api/auth/session')
    ).json()) as { user: { id: string } };
    userId = session.user.id;
    shop = `Bar E2E ${randomBytes(4).toString('hex')}`;
  });

  test.afterEach(async () => {
    await withDb(async (client) => {
      await client.query(
        `DELETE FROM entry_changes WHERE user_id = $1 AND (
           actor_name = $2 OR entry_id IN (
             SELECT id FROM finance_entries WHERE user_id = $1 AND detalle2 = $3
           ))`,
        [userId, keyName, shop],
      );
      await client.query(
        'DELETE FROM finance_entries WHERE user_id = $1 AND detalle2 = $2',
        [userId, shop],
      );
      await client.query(
        'DELETE FROM api_keys WHERE user_id = $1 AND name = $2',
        [userId, keyName],
      );
    });
  });

  test('an agent key made with the keyboard saves an entry, and the owner confirms it', async ({
    page,
    request,
  }) => {
    await page.goto('/user');
    const name = page.getByLabel('Nombre de la nueva llave');
    const forAgent = page.getByRole('checkbox', {
      name: 'Para un agente: guarda movimientos',
    });
    await name.focus();
    await page.keyboard.type(keyName);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(forAgent).toBeFocused();
    await page.keyboard.press('Space');
    await expect(forAgent).toBeChecked();
    await page.keyboard.press('Shift+Tab');
    await expect(
      page.getByRole('button', { name: 'Crear llave' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');

    const shownKey = page.getByText(/^fa_agent_[0-9a-f]{64}$/);
    await expect(shownKey).toBeVisible();
    const key = (await shownKey.innerText()).trim();
    const { origin } = new URL(page.url());
    await expect(
      page.getByText(`${origin}/api/v1/agent/openapi.json`),
    ).toBeVisible();
    await expect(forAgent).not.toBeChecked();
    await expectNoSidewaysScroll(page);

    // From here on the test is the agent. `request` has no session cookie.
    const headers = { 'X-API-Key': key };
    const guide = await request.get('/api/v1/agent/guide', { headers });
    expect(guide.status()).toBe(200);
    const old = await request.post('/api/v1/entries', { headers, data: {} });
    expect(old.status()).toBe(403);

    const frase = `12 euros en ${shop}, con los del trabajo`;
    const saved = await request.post('/api/v1/agent/entries', {
      headers,
      data: { importe: 12, comercio: shop, frase },
    });
    expect(saved.status()).toBe(201);
    const answer = (await saved.json()) as {
      status: string;
      entry: { id: string; comercio: string };
    };
    expect(answer).toMatchObject({
      status: 'needs_review',
      entry: { comercio: shop },
    });

    await page.goto('/records/captures');
    const pending = page.locator('section', {
      has: page.getByRole('heading', { name: 'Por revisar' }),
    });
    const row = pending.getByRole('listitem').filter({ hasText: shop });
    await expect(row.getByText('Comercio nuevo')).toBeVisible();
    await expect(row.getByText(`Desde ${keyName}`)).toBeVisible();
    await expectNoSidewaysScroll(page);

    await row.getByRole('button', { name: `Confirmar ${shop}` }).click();
    const recent = page.locator('section', {
      has: page.getByRole('heading', { name: 'Recientes' }),
    });
    await expect(
      recent
        .getByRole('listitem')
        .filter({ hasText: shop })
        .getByText(`Desde ${keyName}`),
    ).toBeVisible();
    await expect(row).toHaveCount(0);

    const stored = await withDb(
      async (client) =>
        (
          await client.query(
            'SELECT origen FROM finance_entries WHERE id = $1',
            [answer.entry.id],
          )
        ).rows,
    );
    expect(stored).toEqual([{ origen: 'agente' }]);

    // What the agent was told, sent and got filled in, in the window.
    await page.goto(`/records?search=${encodeURIComponent(shop)}`);
    const found = page.getByRole('main').getByRole('listitem');
    await expect(found).toHaveCount(1);
    await found.getByRole('button').first().click();
    const record = page.getByRole('dialog');
    const history = record.getByRole('button', { name: /^Historial/ });
    await expect(history).toContainText(keyName);
    await history.click();
    await expect(record.getByText(`${keyName} lo guardó`)).toBeVisible();
    await expect(record.getByText(`«${frase}»`)).toBeVisible();
    await expect(record.getByText(/^Envió: 12,00\s€ · /)).toContainText(shop);
    await expect(record.getByText(/^FinanzApp puso: /)).toBeVisible();
    await expect(record.getByText('Tú lo confirmaste')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
