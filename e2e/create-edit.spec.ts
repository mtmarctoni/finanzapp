import { randomBytes } from 'node:crypto';

import { test, expect, type Page } from '@playwright/test';

import { signInAsTestUser } from './utils/auth';
import { pick } from './utils/combobox';
import { openQuickAdd } from './utils/quick-add';

test.describe('Create and Edit Finance Entries', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
  });

  test('should add an entry from the quick-add sheet', async ({ page }) => {
    await openQuickAdd(page);
    const sheet = page.getByRole('dialog', { name: 'Nuevo registro' });

    // Nothing filled in yet: the save button names what is missing.
    await expect(sheet.getByRole('button', { name: /Falta/ })).toBeVisible();

    for (const key of ['1', '2', 'Coma decimal', '5']) {
      await sheet.getByRole('button', { name: key, exact: true }).click();
    }
    await sheet.getByLabel('Qué', { exact: true }).fill('Que Sheet E2E');

    await sheet
      .getByRole('group', { name: 'Categoría' })
      .getByRole('button', { name: 'Otra' })
      .click();
    await sheet.getByLabel('Añadir categoría').fill('Tipo E2E');
    await sheet.getByRole('button', { name: 'Usar' }).click();

    await sheet
      .getByRole('group', { name: 'Pago' })
      .getByRole('button', { name: 'Otra' })
      .click();
    await sheet.getByLabel('Añadir pago').fill('Plataforma E2E');
    await sheet.getByRole('button', { name: 'Usar' }).click();

    await sheet.getByRole('button', { name: /Guardar gasto/ }).click();

    await expect(page.getByText('Gasto guardado', { exact: true })).toBeVisible(
      { timeout: 15000 },
    );
    await expect(sheet).toBeHidden();
  });

  test('should create an entry with the full form', async ({ page }) => {
    await Promise.all([
      page.waitForResponse('/api/options'),
      page.goto('/new'),
    ]);

    await expect(
      page.getByRole('heading', { name: 'Nuevo registro' }),
    ).toBeVisible();

    await page.getByLabel('Cantidad').fill('1500');
    await page.getByRole('radio', { name: 'Ingreso' }).click();

    await pick(page, 'Seleccionar categoría...', 'Tipo E2E');
    await pick(page, 'Seleccionar qué...', 'Que E2E');
    await pick(page, 'Seleccionar plataforma...', 'Plataforma E2E');

    await page.getByLabel('Hora').fill('10:30');
    await page.getByLabel('Nota', { exact: true }).fill('Test detalle 1');
    await pick(page, 'Seleccionar comercio...', 'Comercio E2E');

    await page.getByRole('button', { name: 'Guardar' }).click();

    await page.waitForURL(/\/records/, { timeout: 30000 });
  });

  test('should edit an existing entry', async ({ page }) => {
    await page.goto('/records');

    const editButton = page
      .getByRole('button', { name: /Editar entrada/ })
      .first();
    await editButton.waitFor({ state: 'attached', timeout: 10000 });

    await editButton.click();

    await page.waitForURL(/\/edit\//);

    await page.waitForSelector('form');

    await page.getByLabel('Cantidad').fill('2000');

    await page.getByRole('button', { name: 'Actualizar' }).click();

    await page.waitForURL('/records', { timeout: 15000 });
  });
});

/** From the amount to the payment method. */
async function fillWithKeys(page: Page, que: string) {
  await page.keyboard.type('3');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight'); // Ingreso
  for (const text of [que, 'Tipo E2E', 'Plataforma E2E']) {
    await page.keyboard.press('Tab');
    await page.keyboard.type(text);
  }
}

/** Only keys, so that WebKit on a Mac can run it too. */
test.describe('The full form without the mouse', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
    await page.goto('/new');
    // These keys are faster than a person. The options and the answer to "who
    // is signed in" must be there before the first one.
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('textbox', { name: 'Cantidad' })).toBeFocused();
  });

  test('stores the amount as it is written in Spanish', async ({ page }) => {
    const que = `Importe E2E ${randomBytes(4).toString('hex')}`;
    const amount = page.getByRole('textbox', { name: 'Cantidad' });
    await page.keyboard.type('10.500,75');
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    await expect(amount).toHaveValue('0.500,75');
    await page.keyboard.type('2');
    await expect(amount).toHaveValue('20.500,75');

    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight'); // Ingreso
    for (const [field, text] of [
      ['Qué', que],
      ['Categoría', 'Tipo E2E'],
      ['Plataforma de pago', 'Plataforma E2E'],
    ]) {
      await page.keyboard.press('Tab');
      await page.keyboard.type(text);
      await expect(page.getByRole('option', { name: text })).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('combobox', { name: field })).toBeFocused();
    }
    await page.keyboard.press('ControlOrMeta+Enter');

    await page.waitForURL('/records');
    await expect(page.getByRole('row').filter({ hasText: que })).toContainText(
      '20.500,75',
    );
  });

  test('goes on with Tab from a list and takes what was typed', async ({
    page,
  }) => {
    const que = `Lista E2E ${randomBytes(4).toString('hex')}`;
    const list = (name: string) => page.getByRole('combobox', { name });
    await page.keyboard.type('3');
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight'); // Ingreso
    await page.keyboard.press('Tab');
    for (const text of [que, 'Tipo E2E', 'Plataforma E2E']) {
      await page.keyboard.type(text);
      await page.keyboard.press('Tab');
    }
    await expect(list('Quién')).toBeFocused();
    await page.keyboard.type('Ana E2E');
    await page.keyboard.press('Shift+Tab');
    await expect(list('Plataforma de pago')).toBeFocused();
    await expect(list('Quién')).toHaveText('Ana E2E');
    await page.keyboard.press('ControlOrMeta+Enter');

    await page.waitForURL('/records');
    const row = page.getByRole('row').filter({ hasText: que });
    await expect(row).toContainText('Tipo E2E');
    await expect(row).toContainText('Plataforma E2E');
  });

  test('shows why a save failed, above the bar of a phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fillWithKeys(page, 'Que E2E');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+Tab');
    const amount = page.getByRole('textbox', { name: 'Cantidad' });
    await expect(amount).toBeFocused();
    await page.context().setOffline(true);
    await page.keyboard.press('ControlOrMeta+Enter');

    const message = page.getByText('No se ha podido guardar.');
    await expect(message).toBeInViewport({ ratio: 1 });
    const end = await message.evaluate(
      (el) => el.getBoundingClientRect().bottom,
    );
    const bar = page.getByRole('button', { name: 'Guardar' });
    expect(end).toBeLessThan((await bar.boundingBox())?.y ?? 0);
    await expect(amount).toBeFocused();
  });

  test('stores no date with a time in its year', async ({ page }) => {
    const que = `Fecha E2E ${randomBytes(4).toString('hex')}`;
    const date = page.getByLabel('Fecha');
    const typeYear = async (year: string) => {
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.type(year);
    };
    const year = String(new Date().getFullYear());
    await fillWithKeys(page, que);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(date).toBeFocused();
    await typeYear(`${year}0930`);
    await expect(date).toHaveValue(/^\d{4}-/);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page.getByText('El año no es válido')).toBeVisible();
    await expect(date).toBeFocused();

    await typeYear(year);
    await page.keyboard.press('ControlOrMeta+Enter');
    await page.waitForURL('/records');
    await expect(page.getByRole('row').filter({ hasText: que })).toBeVisible();
  });

  test('comes with Tab to the buttons of the tags and the dato', async ({
    page,
  }) => {
    const button = (name: string) => page.getByRole('button', { name });
    await page.getByLabel('Etiquetas').focus();
    await page.keyboard.type('e2e');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await expect(button('Quitar etiqueta e2e')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(button('Añadir dato')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Dato' })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(button('Quitar dato')).toBeFocused();
  });
});
