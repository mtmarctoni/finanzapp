import { test, expect } from '@playwright/test';

import { signInAsTestUser } from './utils/auth';

test.describe('Home Page', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
  });

  test('should load the home page with finance table', async ({ page }) => {
    await page.goto('/records');

    await expect(page).toHaveTitle(/Finanzas Personales/);
    await expect(
      page.getByRole('heading', { name: 'Registros' }),
    ).toBeVisible();

    await expect(
      page.getByRole('combobox', { name: 'Buscar registros' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Aplicar filtros' }),
    ).toBeVisible();

    await expect(
      page.getByRole('columnheader', { name: 'Fecha' }),
    ).toBeVisible();
    await expect(
      page.getByRole('columnheader', { name: 'Acción' }),
    ).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Qué' })).toBeVisible();
    await expect(
      page.getByRole('columnheader', { name: 'Tipo' }),
    ).toBeVisible();
    await expect(
      page.getByRole('columnheader', { name: 'Cantidad' }),
    ).toBeVisible();
    await expect(
      page.getByRole('columnheader', { name: 'Etiquetas' }),
    ).toBeVisible();
  });

  test('row actions are reachable without scrolling sideways', async ({
    page,
  }) => {
    await page.goto('/records');
    const row = page.getByRole('row').nth(1);
    await row.hover();
    const edit = row.getByRole('button', { name: /Editar entrada/ });
    await expect(edit).toBeVisible();
    const scroller = page.getByRole('table').locator('..');
    const btn = await edit.boundingBox();
    const box = await scroller.boundingBox();
    if (!btn || !box) throw new Error('missing bounding box');
    expect(btn.x + btn.width).toBeLessThanOrEqual(box.x + box.width);
    expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(0);
  });

  test('the action bar does not cover the amount', async ({ page }) => {
    await page.goto('/records');
    const row = page.getByRole('row').nth(1);
    await row.hover();
    const bar = await row.getByRole('group').boundingBox();
    const amount = await row.getByRole('cell').last().boundingBox();
    if (!bar || !amount) throw new Error('missing bounding box');
    expect(bar.x + bar.width).toBeLessThanOrEqual(amount.x);
  });

  test('the action bar hides again after a checkbox click', async ({
    page,
  }) => {
    await page.goto('/records');
    const row = page.getByRole('row').nth(1);
    await row.getByRole('checkbox').click();
    await page.getByRole('heading', { name: 'Registros' }).hover();
    await expect(row.getByRole('group')).toHaveCSS('opacity', '0');
  });

  test('the sideways scrollbar stays on screen and hidden columns show a cue', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1100, height: 720 });
    await page.goto('/records');
    await expect(page.getByRole('row').nth(1)).toBeVisible();
    const scroller = page.getByTestId('records-scroll');
    await expect(scroller).toHaveAttribute('data-hidden-right', '');
    await expect(scroller).not.toHaveAttribute('data-hidden-left');
    const box = await scroller.boundingBox();
    if (!box) throw new Error('missing bounding box');
    expect(box.y + box.height).toBeLessThanOrEqual(720);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight <= window.innerHeight,
      ),
    ).toBe(true);

    await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await expect(scroller).toHaveAttribute('data-hidden-left', '');
    await expect(scroller).not.toHaveAttribute('data-hidden-right');
  });

  test('records table uses the full width on a wide screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/records');
    const scroller = page.getByRole('table').locator('..');
    const box = await scroller.boundingBox();
    if (!box) throw new Error('missing bounding box');
    expect(box.width).toBeGreaterThan(1500);
    expect(
      await scroller.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  });

  test('other pages keep the narrow layout', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/dashboard');
    const main = await page.locator('main').boundingBox();
    if (!main) throw new Error('missing bounding box');
    expect(main.width).toBeLessThanOrEqual(1152);
  });

  test('should filter entries by search term', async ({ page }) => {
    await page.goto('/records');
    await page.waitForLoadState('networkidle');

    const searchInput = page.getByRole('combobox', {
      name: 'Buscar registros',
    });
    await expect(searchInput).toBeVisible();
    await searchInput.fill('test search');
    await searchInput.press('Enter');

    await expect(page).toHaveURL(/.*search=test(\+|%20)search.*/, {
      timeout: 15000,
    });
    await page.waitForLoadState('networkidle');
  });

  test('should filter entries by type', async ({ page }) => {
    await page.goto('/records');

    // Type filters are chips that apply on tap.
    await page.getByRole('button', { name: 'Ingresos', exact: true }).click();

    await expect(page).toHaveURL(/.*accion=Ingreso.*/);
    await page.waitForLoadState('networkidle');
  });

  test('should reset filters when clear button is clicked', async ({
    page,
  }) => {
    await page.goto('/records?search=test&accion=Ingreso');

    await expect(
      page.getByRole('combobox', { name: 'Buscar registros' }),
    ).toHaveValue('test');

    await page.getByRole('button', { name: 'Limpiar' }).click();

    await expect(page).toHaveURL(/\/records\?page=1$/);

    await expect(
      page.getByRole('combobox', { name: 'Buscar registros' }),
    ).toHaveValue('');
  });
});
