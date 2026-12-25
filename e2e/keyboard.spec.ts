import { randomBytes } from 'node:crypto';

import { expect, type Page, test } from '@playwright/test';

import { signInAsTestUser } from './utils/auth';

/** Opens "Nuevo registro" on the page and waits for its categories. */
async function openWithN(page: Page) {
  const sheet = page.getByRole('dialog', { name: 'Nuevo registro' });
  await expect(async () => {
    await page.keyboard.press('n'); // pressed again until the page listens
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass();
  // The categories have loaded: "Otra" is not alone in its row.
  await expect(
    sheet.getByRole('group', { name: 'Categoría' }).getByRole('button').nth(1),
  ).toBeVisible();
  return sheet;
}

/** From the amount to the first payment: only the date is left to choose. */
async function fillIn(page: Page, amount: string, que: string) {
  await page.keyboard.type(amount);
  await page.keyboard.press('Tab');
  await page.keyboard.type(que);
  await page.keyboard.press('Tab'); // Añadir nota
  await page.keyboard.press('Tab'); // Categoría
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab'); // Pago
  await page.keyboard.press('Enter');
}

/**
 * The app without the mouse. Safari skips plain buttons with Tab, so the
 * WebKit run also checks that every stop can be reached. Keep this file free
 * of click, check, hover and tap: only keys, focus() and fill().
 */
test.describe('Keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
  });

  test('adds a record without the mouse', async ({ page }) => {
    const que = `Teclado E2E ${randomBytes(4).toString('hex')}`;
    await page.goto('/records');
    const sheet = await openWithN(page);

    await page.keyboard.type('12,5');
    await page.keyboard.press('Tab');
    await page.keyboard.type(que);
    await page.keyboard.press('Tab'); // Añadir nota
    await page.keyboard.press('Tab'); // Categoría
    await page.keyboard.press('ArrowLeft'); // wraps round to Otra
    await page.keyboard.press('Enter');
    await page.keyboard.type('Tipo Teclado E2E');
    await page.keyboard.press('Enter'); // the cursor is now on the new category
    await page.keyboard.press('Tab'); // Pago
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Plataforma E2E');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(sheet).toBeHidden();
    // The list behind the window shows it once, without a reload.
    const row = page.getByRole('row').filter({ hasText: que });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('12,50');
    await expect(row).toContainText('Tipo Teclado E2E');
  });

  test('listens before it knows who is signed in', async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/api/auth/session', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/dashboard');
    const sheet = page.getByRole('dialog', { name: 'Nuevo registro' });
    await expect(async () => {
      await page.keyboard.press('n'); // pressed again until the page listens
      await expect(sheet).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.type('7,5');

    const answered = page.waitForResponse('**/api/auth/session');
    answer();
    await answered;
    await expect(sheet.getByLabel(/^Importe.*7,5/)).toBeVisible();
  });

  test('corrects a category and saves with the keyboard', async ({ page }) => {
    await page.goto('/records');
    const edit = page.getByRole('button', { name: /Editar entrada/ }).first();
    const name = (await edit.getAttribute('aria-label')) ?? '';
    await edit.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/edit\//);

    await expect(page.getByLabel('Cantidad')).toBeFocused();
    await page.keyboard.press('Tab'); // Gasto, Ingreso, Inversión: one stop
    await page.keyboard.press('Tab'); // Qué
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('combobox', { name: 'Categoría' }),
    ).toBeFocused();

    await page.keyboard.type('Tipo E2E');
    await expect(page.getByRole('option', { name: /Tipo E2E/ })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Enter'); // picks it, and saves

    await page.waitForURL('/records');
    await expect(
      page
        .getByRole('row')
        .filter({ has: page.getByRole('button', { name, exact: true }) }),
    ).toContainText('Tipo E2E');
  });

  test('finds a record and opens it with the keyboard', async ({ page }) => {
    const name = 'Alquiler'; // the test data has one for each month
    await page.goto('/dashboard');
    await expect(async () => {
      await page.keyboard.press('g'); // pressed again until the page listens
      await page.keyboard.press('r');
      await expect(page).toHaveURL('/records', { timeout: 1000 });
    }).toPass();
    // Typed at once, also when the list is not there yet.
    await page.keyboard.press('b');
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    const rows = page.locator('tbody').getByRole('row');
    await expect(rows.first()).toContainText(name);
    await expect(rows.filter({ hasNotText: name })).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');

    const record = page.getByRole('dialog', { name });
    await expect(record).toBeVisible();
    // Tab goes round in the window.
    for (const button of [
      /^Editar/,
      /^Duplicar/,
      'Eliminar',
      'Cerrar',
      /^Editar/,
    ]) {
      await page.keyboard.press('Tab');
      await expect(record.getByRole('button', { name: button })).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(record).toBeHidden();
    await expect(
      rows.first().getByRole('button', { name, exact: true }),
    ).toBeFocused();

    // Text without Enter: ↓ searches first, and marks a row of the new list.
    await page.keyboard.press('b');
    await page.keyboard.type('aleatorio');
    await page.keyboard.press('ArrowDown');
    await expect(rows.first()).toContainText('aleatorio');
    await expect(page.locator('tbody tr:focus-within')).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    await expect(rows.first().locator(':focus')).toHaveCount(1);
  });

  test('leaves the old rows alone while the next page loads', async ({
    page,
  }) => {
    await page.goto('/records?itemsPerPage=5');
    const rows = page.locator('tbody').getByRole('row');
    await expect(rows).toHaveCount(5);
    await expect(async () => {
      await page.keyboard.press('ArrowDown'); // pressed again until the page listens
      await expect(page.locator('tbody tr:focus-within')).toHaveCount(1, {
        timeout: 1000,
      });
    }).toPass();
    const old = (await rows.first().textContent()) ?? '';

    let letRowsIn = () => {};
    const held = new Promise<void>((resolve) => {
      letRowsIn = resolve;
    });
    await page.route(/\/api\/entries\?.*page=2/, async (route) => {
      await held;
      await route.continue();
    });
    // Delete, because WebKit goes back a page on a Backspace that nothing uses.
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Delete'); // the address is still the old one
    await page.waitForURL(/page=2/);
    await page.keyboard.press('Delete'); // the rows are still the old ones
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Delete');
    await rows
      .first()
      .getByRole('button', { name: /Eliminar entrada/ })
      .focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(rows.first()).toHaveText(old);
    letRowsIn();

    await expect(rows.first()).not.toHaveText(old);
    await expect(
      page.getByText('Registro eliminado', { exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    await expect(rows.first().locator(':focus')).toHaveCount(1);
  });

  test('leaves the old rows alone after a link in the side menu', async ({
    page,
  }) => {
    await page.goto('/records?itemsPerPage=5&page=2');
    const rows = page.locator('tbody').getByRole('row');
    await expect(rows).toHaveCount(5);
    await expect(async () => {
      await page.keyboard.press('ArrowDown'); // pressed again until the page listens
      await expect(page.locator('tbody tr:focus-within')).toHaveCount(1, {
        timeout: 1000,
      });
    }).toPass();

    let letPageIn = () => {};
    const held = new Promise<void>((resolve) => {
      letPageIn = resolve;
    });
    const isNextPage = (url: URL) =>
      url.pathname === '/records' && !url.searchParams.has('page');
    await page.route(isNextPage, async (route) => {
      await held;
      await route.continue();
    });
    const asked = page.waitForRequest((request) =>
      isNextPage(new URL(request.url())),
    );
    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: /^Registros/ })
      .focus();
    await page.keyboard.press('Enter');
    await asked;
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Delete');
    await expect(rows).toHaveCount(5);
    letPageIn();

    await page.waitForURL('/records');
    await expect(rows).not.toHaveCount(5);
    await expect(
      page.getByText('Registro eliminado', { exact: true }),
    ).toHaveCount(0);
  });

  test('goes back to the same page of a search after a correction', async ({
    page,
  }) => {
    const list = '/records?search=Alquiler&itemsPerPage=5&page=2';
    await page.goto(list);
    const rows = page.locator('tbody').getByRole('row');
    const second = rows.nth(1).locator(':focus');
    await expect(rows).toHaveCount(5);
    await expect(async () => {
      await page.keyboard.press('ArrowDown'); // pressed again until the page listens
      await expect(second).toHaveCount(1, { timeout: 1000 });
    }).toPass();
    await page.keyboard.press('e');
    await page.waitForURL(/\/edit\//);
    await expect(
      page.getByRole('button', { name: 'Actualizar' }),
    ).toBeEnabled();
    await page.keyboard.press('ControlOrMeta+Enter');

    await page.waitForURL(list);
    await expect(rows).toHaveCount(5);
    await page.keyboard.press('ArrowDown');
    await expect(second).toHaveCount(1);
  });

  test('moves and opens in a narrow window', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 600 });
    await page.goto('/records');
    const rows = page.getByRole('main').getByRole('listitem');
    const second = rows.nth(1).locator(':focus');
    await expect(async () => {
      await page.keyboard.press('ArrowDown'); // pressed again until the page listens
      await expect(second).toHaveCount(1, { timeout: 1000 });
    }).toPass();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(second).toHaveCount(1);
    await page.keyboard.press('ArrowUp');
    await expect(rows.first().locator(':focus')).toHaveCount(1);
  });

  test('deletes a row and brings it back', async ({ page }) => {
    await page.goto('/records');
    const rows = page.locator('tbody').getByRole('row');
    await expect(rows.first()).toBeVisible();
    const before = await rows.count();
    const edit = await rows
      .first()
      .getByRole('button', { name: /^Editar entrada/ })
      .getAttribute('aria-label');
    const deleted = page.getByLabel(edit ?? '', { exact: true });
    await expect(async () => {
      await page.keyboard.press('b'); // pressed again until the page listens
      await expect(
        page.getByRole('combobox', { name: 'Buscar registros' }),
      ).toBeFocused({ timeout: 1000 });
    }).toPass();

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Backspace');
    await expect(
      page.getByText('Registro eliminado', { exact: true }).first(),
    ).toBeVisible();
    await expect(rows).toHaveCount(before - 1);
    await expect(deleted).toHaveCount(0);

    // Neither Esc nor the next message takes "Deshacer" away.
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('d');
    await expect(
      page.getByText('Registro duplicado', { exact: true }).first(),
    ).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');
    await expect(deleted).toHaveCount(1);
  });

  test('stores the date that was typed', async ({ page, browserName }) => {
    const que = `Fecha E2E ${randomBytes(4).toString('hex')}`;
    await page.goto('/records');
    const sheet = await openWithN(page);
    const date = sheet.getByLabel('Fecha y hora');
    await fillIn(page, '5', que);
    await date.focus();
    await page.keyboard.press('Backspace'); // its first part is empty now
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(sheet.getByText('Fecha incompleta')).toBeVisible();
    await expect(date).toBeFocused();

    // Day and month are the same: some browsers want the month first.
    for (const part of ['02', '02', '2025', '09', '30']) {
      await page.keyboard.type(part);
      // Safari does not go to the next part by itself.
      if (browserName === 'webkit') await page.keyboard.press('ArrowRight');
    }
    // 21 in the afternoon, where the browser also asks for AM or PM.
    await expect(sheet.getByText(/^2 feb 2025, (09|21):30$/)).toBeVisible();
    const typed = await date.inputValue();
    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(sheet).toBeHidden();
    const found = await page.request.get(
      `/api/entries?search=${encodeURIComponent(que)}`,
    );
    const { data } = await found.json();
    expect(data).toHaveLength(1);
    expect(new Date(data[0].fecha)).toEqual(new Date(typed));
  });

  test('starts the next record while the first is being saved', async ({
    page,
  }) => {
    const name = `Seguido E2E ${randomBytes(4).toString('hex')}`;
    await page.goto('/records');
    const sheet = await openWithN(page);
    const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
    await page.route('**/records', async (route) => {
      if (route.request().method() === 'POST') await held;
      await route.continue();
    });

    await fillIn(page, '3,5', `${name} uno`);
    const sent = page.waitForRequest((request) => request.method() === 'POST');
    await page.keyboard.press('ControlOrMeta+Enter');
    await page.keyboard.press('n');
    await sent;
    await fillIn(page, '4', `${name} dos`);
    letGo();
    await expect(
      page.getByText('Gasto guardado', { exact: true }).first(),
    ).toBeVisible();
    await expect(sheet.getByLabel('Importe 4 euros')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(sheet).toBeHidden();

    const found = await page.request.get(
      `/api/entries?search=${encodeURIComponent(name)}`,
    );
    const { data } = await found.json();
    const amounts = data.map((entry: { que: string; cantidad: number }) => [
      entry.que,
      Number(entry.cantidad),
    ]);
    expect(Object.fromEntries(amounts)).toEqual({
      [`${name} uno`]: 3.5,
      [`${name} dos`]: 4,
    });
    expect(data).toHaveLength(2);
  });

  test('fills in the form behind the window with the AI, at the second try', async ({
    page,
  }) => {
    const answers = [
      { success: false, error: 'No se ha entendido.' },
      { success: true, parsedData: { que: 'Cena', cantidad: 23.5 } },
    ];
    await page.route('**/api/ai/parse-for-form', async (route) => {
      await route.fulfill({ json: answers.shift() });
    });
    await page.goto('/new');
    const amount = page.getByLabel('Cantidad');
    await expect(amount).toBeFocused();
    await page.keyboard.press('Shift+Tab'); // out of the form, where N is a letter
    await openWithN(page);
    await page.keyboard.press('Shift+Tab'); // Gasto
    await page.keyboard.press('Shift+Tab'); // Foto de recibo
    await page.keyboard.press('Shift+Tab'); // Escribir con IA
    await page.keyboard.press('Enter');
    const sentence = page.getByLabel('Describe tu entrada');
    await expect(sentence).toBeFocused();
    await page.keyboard.type('cena');
    await page.keyboard.press('Enter');
    await expect(page.getByText('No se ha entendido.')).toBeVisible();
    await page.keyboard.type(' 23,50');
    await expect(sentence).toHaveValue('cena 23,50');
    await page.keyboard.press('Enter');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(amount).toBeFocused();
    await expect(amount).toHaveValue('23,5');
  });
});
