import { randomBytes } from 'node:crypto';

import { test as base, expect, type Page } from '@playwright/test';

import { signInAsTestUser } from './utils/auth';
import { openReceiptSheet } from './utils/quick-add';

/** Smallest byte sequence the server accepts as a JPEG (SOI + marker). */
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const CANNED_PARSE = {
  success: true,
  duplicate: false,
  parsedData: {
    fecha: '2026-09-20',
    hora: 12,
    minuto: 30,
    tipo: 'Comida',
    accion: 'Gasto',
    plataforma_pago: 'Visa',
    cantidad: 43.2,
    detalle1: 'Leche y pan',
  },
  receipt: {
    confianza: 0.9,
    needsReview: false,
    reviewReasons: [],
  },
  providerUsed: 'opencode',
  modelUsed: 'mimo-v2.5-free',
};

/** Entries by Qué, which every test run makes unique. */
async function receiptEntries(page: Page, que: string) {
  const response = await page.request.get(
    `/api/entries?${new URLSearchParams({ que, accion: 'todos' })}`,
  );
  expect(response.ok()).toBe(true);
  return (await response.json()) as {
    totalItems: number;
    data: {
      id: string;
      que: string;
      tipo: string;
      cantidad: number | string;
      detalle1: string | null;
      detalle2: string | null;
    }[];
  };
}

const test = base.extend<{
  receipt: { que: string; contentHash: string };
}>({
  receipt: [
    async ({ page }, use) => {
      // Browsers, retries and repeated runs share a user and database, but
      // must each exercise a fresh save.
      const contentHash = randomBytes(32).toString('hex');
      const que = `Supermercado E2E ${contentHash}`;
      await use({ que, contentHash });

      // Teardown has its own budget, including after a failed or timed-out test.
      const entries = await receiptEntries(page, que);
      if (entries.totalItems > 0) {
        await page.goto(
          `/records?${new URLSearchParams({ que, accion: 'todos' })}`,
        );
        for (const entry of entries.data) {
          await page
            .getByRole('button', {
              name: `Eliminar entrada ${entry.id}`,
              exact: true,
            })
            .click();
        }
        await expect(async () => {
          expect((await receiptEntries(page, que)).totalItems).toBe(0);
        }).toPass({ timeout: 15000 });
      }
    },
    { timeout: 30000 },
  ],
});

test.describe('Receipt upload', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsTestUser(page);
  });

  test('prefills the form the way the owner files the shop, and saves what they correct', async ({
    page,
    receipt,
  }) => {
    expect((await receiptEntries(page, receipt.que)).totalItems).toBe(0);

    await page.route('**/api/ai/parse-receipt', async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          ...CANNED_PARSE,
          parsedData: {
            ...CANNED_PARSE.parsedData,
            que: receipt.que,
            detalle2: 'Mercadona',
          },
          receipt: {
            ...CANNED_PARSE.receipt,
            contentHash: receipt.contentHash,
            comercio: 'MERCADONA AVDA DIAGONAL 0412',
          },
        },
      });
    });

    await openReceiptSheet(page);
    await page.getByLabel('Sube una foto de un recibo').setInputFiles({
      name: 'recibo.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG_BYTES,
    });
    await page.getByRole('button', { name: 'Analizar recibo' }).click();

    await expect(page).toHaveURL(/\/new\?/);
    await expect(page).toHaveURL(/rcpt=1/);
    await expect(
      page.getByRole('heading', { name: 'Revisar entrada' }),
    ).toBeVisible();

    // The category/merchant options are fetched after /new mounts, so wait for
    // the network to settle before clicking a combobox. (The plan's
    // `waitForResponse('/api/options')` works but can lose the race, because it
    // is registered after the navigation that triggers the request.)
    await page.waitForLoadState('networkidle');

    // The owner's own names arrive as they are: "Comida" is not turned into
    // the standard "Restaurantes".
    const category = page.getByRole('combobox', { name: 'Categoría' });
    await expect(category).toHaveText('Comida');
    await expect(page.getByRole('combobox', { name: 'Qué' })).toHaveText(
      receipt.que,
    );
    await expect(page.getByRole('combobox', { name: 'Comercio' })).toHaveText(
      'Mercadona',
    );

    // The user disagrees with the category.
    await category.click();
    await page.getByRole('option', { name: 'Limpieza' }).click();

    await page.getByRole('button', { name: 'Guardar' }).click();
    await page.waitForURL(/\/records/, { timeout: 30000 });

    const saved = await receiptEntries(page, receipt.que);
    expect(saved.totalItems).toBe(1);
    expect(saved.data).toHaveLength(1);
    expect(saved.data[0]).toMatchObject({
      que: receipt.que,
      tipo: 'Limpieza',
      detalle1: 'Leche y pan',
      detalle2: 'Mercadona',
    });
    expect(Number(saved.data[0].cantidad)).toBe(43.2);
  });

  test('rejects a non-image before the model is reached', async ({ page }) => {
    // Deliberately not stubbed: the point is the server's own magic-byte guard.
    await openReceiptSheet(page);
    await page.getByLabel('Sube una foto de un recibo').setInputFiles({
      name: 'recibo.png',
      mimeType: 'image/png',
      buffer: Buffer.from('<!doctype html><script>alert(1)</script>'),
    });
    await page.getByRole('button', { name: 'Analizar recibo' }).click();

    // 415 from validateImageUpload, with a message that tells the user what
    // the accepted formats are.
    await expect(
      page.getByRole('status').filter({ hasText: 'no es una imagen válida' }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('says so when the receipt is already saved', async ({ page }) => {
    await page.route('**/api/ai/parse-receipt', async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          duplicate: true,
          duplicateKind: 'exact',
          entry: {
            id: 'e-1',
            que: 'Supermercado',
            comercio: 'Mercadona E2E',
            cantidad: '43.2',
          },
        },
      });
    });

    await openReceiptSheet(page);
    await page.getByLabel('Sube una foto de un recibo').setInputFiles({
      name: 'recibo.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG_BYTES,
    });
    await page.getByRole('button', { name: 'Analizar recibo' }).click();

    await expect(
      page.getByRole('status').filter({
        hasText: 'Ya tienes esta entrada: Mercadona E2E, 43,20 €.',
      }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard/);
  });
});
