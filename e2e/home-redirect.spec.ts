import { test, expect } from '@playwright/test';

import { signInAsTestUser } from './utils/auth';

// Changing an entry revalidates `/`. A statically cached `/` answered the next
// visit with two Location headers, which WebKit joins into the address
// "/dashboard, /dashboard" and so lands on a 404. Only a production build
// caches the page, so this cannot fail against `pnpm dev`.
test('home still redirects to the dashboard after an entry changes', async ({
  page,
  request,
}) => {
  await signInAsTestUser(page);
  await page.goto('/records');

  // The table deletes when the undo window ends, through the entries route.
  const deleted = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname === '/api/entries',
    { timeout: 20000 },
  );
  await page
    .getByRole('button', { name: /Eliminar entrada/ })
    .first()
    .click();
  await deleted;

  const home = await request.get('/', { maxRedirects: 0 });
  expect(home.status()).toBe(307);
  expect(
    home
      .headersArray()
      .filter((header) => header.name.toLowerCase() === 'location')
      .map((header) => header.value),
  ).toEqual(['/dashboard']);
});
