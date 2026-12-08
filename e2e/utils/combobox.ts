import type { Page } from '@playwright/test';

/** Opens a combobox by its placeholder, types a new value and keeps it. */
export async function pick(page: Page, placeholder: string, value: string) {
  await page.getByText(placeholder, { exact: true }).click();
  await page.getByPlaceholder('Buscar...').last().fill(value);
  await page.keyboard.press('Enter');
}
