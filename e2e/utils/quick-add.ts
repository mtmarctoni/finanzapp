import { expect, type Page } from '@playwright/test';

/** Opens the global quick-add sheet from whatever navigation is on screen. */
export async function openQuickAdd(page: Page) {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Nuevo registro' }).first().click();
  await page.getByRole('dialog', { name: 'Nuevo registro' }).waitFor();
}

/** Opens the sheet and switches it to the receipt-photo panel. */
export async function openReceiptSheet(page: Page) {
  await openQuickAdd(page);
  await page.getByRole('button', { name: 'Foto de recibo' }).click();
}

/** Opens "Nuevo registro" on the page with N, and waits for its categories. */
export async function openWithN(page: Page) {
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
export async function fillIn(page: Page, amount: string, que: string) {
  await page.keyboard.type(amount);
  await page.keyboard.press('Tab');
  await page.keyboard.type(que);
  await page.keyboard.press('Tab'); // Añadir nota
  await page.keyboard.press('Tab'); // Categoría
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab'); // Pago
  await page.keyboard.press('Enter');
}
