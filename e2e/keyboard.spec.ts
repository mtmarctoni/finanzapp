import { randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { signInAsTestUser } from './utils/auth';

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
    const sheet = page.getByRole('dialog', { name: 'Nuevo registro' });
    await page.goto('/records');
    await expect(async () => {
      await page.keyboard.press('n'); // pressed again until the page listens
      await expect(sheet).toBeVisible({ timeout: 1000 });
    }).toPass();
    // The categories have loaded: "Otra" is not alone in its row.
    await expect(
      sheet
        .getByRole('group', { name: 'Categoría' })
        .getByRole('button')
        .nth(1),
    ).toBeVisible();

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
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Enter');

    await page.waitForURL('/records');
    await expect(
      page
        .getByRole('row')
        .filter({ has: page.getByRole('button', { name, exact: true }) }),
    ).toContainText('Tipo E2E');
  });
});
