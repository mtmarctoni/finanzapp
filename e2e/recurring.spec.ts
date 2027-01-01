import { randomBytes, randomUUID } from 'node:crypto';

import {
  test as base,
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { createClient } from '@vercel/postgres';

import { configureLocalDatabase } from '@/lib/db-local';

import { signInAsTestUser } from './utils/auth';

/**
 * Recurrentes in January 2027, the first month that opens. No test depends on
 * today. Each one has a payment of its own and saves only that one: it takes
 * the tick off all rows first.
 */
const JANUARY = '/recurring?mes=2027-01';

const DB_URL =
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty variable must fall back too
  process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;

type CleanupTask = (page: Page) => Promise<void>;

// Fixture teardown has its own budget and runs before the page is disposed.
// Cleanup in a test's finally block can mask the original error once the
// test's timeout is exhausted.
const test = base.extend<{ cleanup: (task: CleanupTask) => void }>({
  cleanup: [
    async ({ page }, use) => {
      const tasks: CleanupTask[] = [];
      await use((task) => tasks.push(task));
      for (const task of tasks) await task(page);
    },
    { timeout: 30000 },
  ],
});

/** A name no other test, browser or earlier run will have used. */
function uniqueName(testInfo: TestInfo, label: string) {
  return `${label} E2E ${testInfo.project.name} ${Date.now().toString(36)}`;
}

async function deletePayment(page: Page, name: string) {
  const response = await page.request.get('/api/recurring');
  expect(response.ok()).toBe(true);
  const payments = (await response.json()) as { id: string; name: string }[];
  for (const payment of payments.filter((p) => p.name === name)) {
    const deleted = await page.request.delete('/api/recurring', {
      data: { id: payment.id },
    });
    expect(deleted.ok()).toBe(true);
  }
}

/** The entries with this name, as the list of Registros gets them. */
async function entriesOf(page: Page, name: string) {
  const response = await page.request.get(
    `/api/entries?${new URLSearchParams({ que: name, accion: 'todos' }).toString()}`,
  );
  expect(response.ok()).toBe(true);
  const { data } = (await response.json()) as {
    data: { id: string; fecha: string; cantidad: number | string }[];
  };
  return data;
}

/**
 * Deletes the payment and its entries. It calls the delete route directly: the
 * records table waits out an undo window before it deletes.
 */
async function cleanUp(page: Page, name: string) {
  await deletePayment(page, name);
  const ids = (await entriesOf(page, name)).map((entry) => entry.id);
  if (ids.length === 0) return;
  const deleted = await page.request.delete('/api/entries', { data: { ids } });
  expect(deleted.ok()).toBe(true);
}

/** A payment of 48 € that comes every month from `first` on. */
async function addPayment(page: Page, name: string, first: string) {
  const created = await page.request.post('/api/recurring', {
    data: {
      name,
      accion: 'Gasto',
      tipo: 'Recurrente E2E',
      detalle1: '',
      detalle2: '',
      importe: 48,
      active: true,
      plataforma_pago: 'Tarjeta',
      tags: [],
      cuenta_pagos: false,
      plan_total: null,
      every_n: 1,
      unit: 'month',
      first_dates: [first],
      ends_on: null,
    },
  });
  expect(created.ok()).toBe(true);
}

/** An entry of 48 € without a link, straight in the database. */
async function addEntry(page: Page, name: string, day: string) {
  const session = (await (
    await page.request.get('/api/auth/session')
  ).json()) as { user: { id: string } };
  configureLocalDatabase(DB_URL);
  const client = createClient({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO finance_entries (
         id, fecha, tipo, accion, que, plataforma_pago, cantidad, quien,
         user_id, content_hash
       ) VALUES ($1, $2, 'Recurrente E2E', 'Gasto', $3, 'Tarjeta', 48, 'Yo',
         $4, $5)`,
      [
        randomUUID(),
        `${day}T00:00:00.000Z`,
        name,
        session.user.id,
        randomBytes(32).toString('hex'),
      ],
    );
  } finally {
    await client.end();
  }
}

const rowOf = (page: Page, name: string) =>
  page.locator('[data-shortcut-row]').filter({ hasText: name });

/** Opens January and takes the tick off every row. */
async function openJanuary(page: Page, name: string): Promise<Locator> {
  await page.goto(JANUARY);
  const row = rowOf(page, name);
  await expect(row).toBeVisible();
  const all = page.getByRole('checkbox', { name: 'Marcar todos' });
  // There is no such box when nothing is open.
  if (await all.isVisible()) {
    await all.press('Space');
    await expect(all).not.toBeChecked();
  }
  return row;
}

/** Moves down with the keys until the row of `name` is marked. */
async function markRow(page: Page, name: string) {
  await expect(async () => {
    await page.keyboard.press('ArrowDown');
    await expect(
      page
        .locator('[data-shortcut-row]:focus-within')
        .filter({ hasText: name }),
    ).toHaveCount(1, { timeout: 100 });
  }).toPass({ intervals: [0], timeout: 20_000 });
}

test.describe('Recurrentes', () => {
  // One after the other: a save stops when another test changes January.
  test.describe.configure({ mode: 'default' });

  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
  });

  test('makes a payment in the form', async ({ page, cleanup }, testInfo) => {
    const name = uniqueName(testInfo, 'Seguro');
    cleanup(async (cleanupPage) => await cleanUp(cleanupPage, name));

    await page.goto('/recurring');
    await expect(
      page.getByRole('heading', { name: 'Recurrentes', level: 1 }),
    ).toBeVisible();

    // The form loads its categories when it opens; selecting one before
    // they arrive would hit the loading placeholders.
    await Promise.all([
      page.waitForResponse('/api/options'),
      page.getByRole('button', { name: 'Nuevo', exact: true }).click(),
    ]);
    const dialog = page.getByRole('dialog', { name: 'Nuevo recurrente' });

    await dialog.getByLabel('Nombre', { exact: true }).fill(name);
    await dialog.getByLabel('Importe').fill('420');
    const category = dialog
      .getByRole('combobox')
      .filter({ hasText: /Seleccionar categoría|Recurrente E2E/ });
    await category.click();
    await page.getByPlaceholder('Buscar...').last().fill('Recurrente E2E');
    // The category may already exist from another browser's run. Click
    // either its exact option or the create option, after cmdk renders it.
    await page
      .getByRole('option', { name: /^(Crear ")?Recurrente E2E"?$/ })
      .click();
    await expect(category).toHaveText('Recurrente E2E');
    await dialog.getByRole('combobox', { name: 'Se repite' }).click();
    await page.getByRole('option', { name: 'Cada año' }).click();
    await dialog.getByLabel('Próximo pago').fill('2027-03-14');
    await expect(dialog.getByText(/^Vendrá el 14 mar 2027/)).toBeVisible();

    await dialog.getByRole('button', { name: 'Añadir registro' }).click();

    await expect(
      page.getByText('Registro recurrente añadido correctamente', {
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await expect(dialog).toBeHidden();
    await page.getByRole('link', { name: 'Todos', exact: true }).click();
    await expect(
      page.getByRole('button', { name: `Ver ${name}` }),
    ).toContainText('Cada año, 14 mar');
  });

  test('saves a month with the keys alone', async ({
    page,
    cleanup,
  }, testInfo) => {
    const name = uniqueName(testInfo, 'Gimnasio');
    cleanup(async (cleanupPage) => await cleanUp(cleanupPage, name));
    await addPayment(page, name, '2027-01-15');
    await openJanuary(page, name);

    await markRow(page, name);
    await page.keyboard.press('Space');
    await expect(
      page.getByRole('checkbox', { name: `Guardar ${name}, 15 de enero` }),
    ).toBeChecked();
    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(
      page.getByText('1 pago guardado en enero', { exact: true }),
    ).toBeVisible();
    const entries = await entriesOf(page, name);
    expect(entries).toHaveLength(1);
    expect(entries[0].fecha).toBe('2027-01-15T00:00:00.000Z');
  });

  test('proposes a corrected amount in February', async ({
    page,
    cleanup,
  }, testInfo) => {
    const name = uniqueName(testInfo, 'Luz');
    cleanup(async (cleanupPage) => await cleanUp(cleanupPage, name));
    await addPayment(page, name, '2027-01-12');
    const row = await openJanuary(page, name);

    const amount = row.getByLabel(`Importe de ${name}, 12 de enero`);
    await expect(amount).toHaveValue('48,00');
    await amount.fill('51,37');
    await row.getByRole('checkbox').press('Space');
    await page.getByRole('button', { name: /^Guardar 1 pago/ }).click();
    await expect(
      page.getByText(/^Importe nuevo para la próxima vez: .*51,37/),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Mes siguiente' }).click();
    await expect(
      page.getByRole('heading', { name: 'Febrero 2027' }),
    ).toBeVisible();
    // In a field when February has begun, else as text.
    await expect
      .poll(
        async () =>
          await rowOf(page, name).evaluate(
            (li) =>
              `${li.textContent} ${li.querySelector<HTMLInputElement>('input[inputmode]')?.value ?? ''}`,
          ),
      )
      .toContain('51,37');
  });

  test('finds what is in Registros already', async ({
    page,
    cleanup,
  }, testInfo) => {
    test.skip(!DB_URL, 'needs the database URL the app uses');
    const name = uniqueName(testInfo, 'Internet');
    cleanup(async (cleanupPage) => await cleanUp(cleanupPage, name));
    await addPayment(page, name, '2027-01-03');
    await addEntry(page, name, '2027-01-04');
    const row = await openJanuary(page, name);

    await expect(row).toContainText('Ya estaba en Registros, del 4 ene');
    await row.getByRole('button', { name: 'No es este' }).click();
    await expect(row.getByRole('checkbox')).toBeVisible();
    await expect(row).toContainText('No es el del 4 ene');
    await row.getByRole('button', { name: 'Sí es este' }).click();
    await expect(row).toContainText('Ya estaba en Registros, del 4 ene');

    await page.getByRole('button', { name: /^Confirmar \d+ pago/ }).click();
    await expect(
      page.getByText(/^\d+ pagos? confirmados? en enero$/),
    ).toBeVisible();
    expect(await entriesOf(page, name)).toHaveLength(1);
  });

  test('takes a save back', async ({ page, cleanup }, testInfo) => {
    const name = uniqueName(testInfo, 'Agua');
    cleanup(async (cleanupPage) => await cleanUp(cleanupPage, name));
    await addPayment(page, name, '2027-01-20');
    const row = await openJanuary(page, name);

    await row.getByRole('checkbox').press('Space');
    await page.getByRole('button', { name: /^Guardar 1 pago/ }).click();
    await expect(row.getByRole('checkbox')).toBeHidden();
    expect(await entriesOf(page, name)).toHaveLength(1);

    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect(row.getByRole('checkbox')).toBeVisible();
    expect(await entriesOf(page, name)).toEqual([]);
  });

  test('puts an entry on the list and comes back', async ({
    page,
    cleanup,
  }, testInfo) => {
    test.skip(!DB_URL, 'needs the database URL the app uses');
    const name = uniqueName(testInfo, 'Tenis');
    cleanup(async (cleanupPage) => await cleanUp(cleanupPage, name));
    await addEntry(page, name, '2026-03-14');

    await page.goto(`/records?search=${encodeURIComponent(name)}`);
    await expect(rowOf(page, name)).toBeVisible();
    await markRow(page, name);
    await page.keyboard.press('Enter');
    const entry = page.getByRole('dialog', { name });
    await entry.getByRole('button', { name: 'Se repite' }).click();

    const form = page.getByRole('dialog', { name: 'Nuevo recurrente' });
    await expect(form.getByLabel('Nombre', { exact: true })).toHaveValue(name);
    await form.getByRole('combobox', { name: 'Se repite' }).click();
    await page.getByRole('option', { name: 'Cada año' }).click();
    await expect(form.getByLabel('Próximo pago')).toHaveValue('2027-03-14');
    await Promise.all([
      // The list loads again. Only then its entry knows the payment.
      page.waitForResponse((response) =>
        new URL(response.url()).pathname.startsWith('/api/entries'),
      ),
      form.getByRole('button', { name: 'Añadir registro' }).click(),
    ]);

    await expect(form).toBeHidden();
    const back = rowOf(page, name).getByRole('button', { name, exact: true });
    await expect(back).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(
      entry.getByRole('link', { name: 'Cada año, 14 mar' }),
    ).toBeVisible();
    await expect(entry).toContainText('Pago recurrente');
  });

  test('fits on a phone', async ({ page, cleanup }, testInfo) => {
    const name = uniqueName(testInfo, 'Alquiler');
    cleanup(async (cleanupPage) => await cleanUp(cleanupPage, name));
    await addPayment(page, name, '2027-01-08');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(JANUARY);
    await expect(rowOf(page, name)).toBeVisible();

    const tops: number[] = [];
    for (const sum of [
      'Ingresos',
      '− Gastos',
      '= Ahorro',
      '− Inversión',
      '= Libre',
    ]) {
      const box = await page
        .getByRole('term')
        .filter({ hasText: sum })
        .boundingBox();
      tops.push(box?.y ?? 0);
    }
    expect(tops).toEqual(tops.toSorted((a, b) => a - b));
    expect(new Set(tops).size).toBe(5);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
});
