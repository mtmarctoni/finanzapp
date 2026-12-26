import { expect, type Page, test } from '@playwright/test';

import { signInAsTestUser } from './utils/auth';

const NO_BILLS = { 500: 0, 200: 0, 100: 0, 50: 0 };

/** The browsers share one database, and a failed test runs again. */
async function emptyBox(page: Page) {
  const movements = '/api/safebox/movements';
  // While this count is the last row, no delete leaves less than nothing.
  const saved = await page.request.post(movements, {
    data: {
      id: crypto.randomUUID(),
      movementType: 'count',
      bills: NO_BILLS,
    },
  });
  const { id } = await saved.json();
  const { rows } = await (await page.request.get('/api/safebox')).json();
  for (const row of rows as { id: string }[]) {
    if (row.id !== id) await page.request.delete(`${movements}/${row.id}`);
  }
  await page.request.delete(`${movements}/${id}`);
}

/**
 * Only keys and focus(), like `keyboard.spec.ts`: the WebKit run then also
 * checks that Safari reaches everything.
 */
test('keeps the cash of a month without showing it', async ({ page }) => {
  await signInAsTestUser(page);
  await emptyBox(page);
  await page.clock.install();

  // By its tag: behind an open window it has no role.
  const cash = page.locator('main');
  const rows = cash.getByRole('listitem');
  const sheet = page.getByRole('dialog');
  const save = async () => await page.keyboard.press('ControlOrMeta+Enter');
  /** Opens a window and types how many bills of 500, 200, 100 and 50 €. */
  const fillIn = async (button: string, ...counts: number[]) => {
    await cash.getByRole('button', { name: button }).press('Enter');
    await expect(sheet.getByLabel('Billetes de 500 €')).toBeFocused();
    for (const count of counts) {
      await page.keyboard.type(String(count));
      await page.keyboard.press('Tab');
    }
  };

  await page.goto('/safebox');
  await expect(page).toHaveURL('/cash');
  await expect(page.getByRole('heading', { name: 'Caja débil' })).toBeVisible();

  // The first count has nothing to compare with.
  await fillIn('Contar ahora', 0, 2, 1, 4);
  await save();
  await expect(sheet.getByText('Recuento guardado.')).toBeVisible();
  await page.keyboard.press('Enter'); // Cerrar
  await expect(sheet).toBeHidden();
  await expect(cash.getByText('Contada hoy.')).toBeVisible();
  await expect(cash).not.toContainText('700');
  await page.keyboard.press('m');
  await expect(cash).toContainText('700,00');
  await page.keyboard.press('m');
  await expect(cash).not.toContainText('700');

  // One bill goes out, and is written down.
  await fillIn('Retirar', 0, 0, 0, 1);
  await expect(
    sheet.getByRole('radio', { name: /^Después del recuento/ }),
  ).toBeChecked();
  await save();
  await expect(sheet).toBeHidden();
  await expect(rows).toHaveCount(2);
  await page.keyboard.press('m');
  await expect(cash).toContainText('650,00');

  // Another one was not. Contar hides the amounts first.
  await fillIn('Contar', 0, 2, 1, 2);
  await expect(cash).not.toContainText('650');
  await save();
  await expect(sheet.getByText('Falta 1 billete de 50 €')).toBeVisible();
  await save(); // Guardar recuento
  await expect(sheet).toBeHidden();
  await expect(rows.first()).toContainText('No cuadra');

  // Remembered later: it explains the difference and takes nothing off twice.
  await fillIn('Retirar', 0, 0, 0, 1);
  await expect(sheet.getByRole('radio', { checked: true })).toHaveCount(0);
  await sheet.getByLabel('Nota (opcional)').focus();
  await page.keyboard.press('Tab');
  await expect(
    sheet.getByRole('radio', { name: /^Antes del recuento/ }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    sheet.getByRole('radio', { name: /^Entre los recuentos/ }),
  ).toBeChecked();
  await expect(sheet.getByText(/no cambia lo que hay ahora/)).toBeVisible();
  await save();
  await expect(sheet).toBeHidden();
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('Cuadra');
  await page.keyboard.press('m');
  await expect(cash).toContainText('600,00');

  // It hides after a minute without use, and when the person leaves.
  await page.clock.fastForward(61_000);
  await expect(cash).not.toContainText('600');
  await page.keyboard.press('m');
  await expect(cash).toContainText('600,00');
  await page.keyboard.press('g');
  await page.keyboard.press('i');
  await expect(page).toHaveURL('/dashboard');
  await page.keyboard.press('g');
  await page.keyboard.press('f');
  await expect(page).toHaveURL('/cash');
  await expect(rows).toHaveCount(4);
  await expect(cash).not.toContainText('600');
});
