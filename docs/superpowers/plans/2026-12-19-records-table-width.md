# Records table full width Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On desktop, the records table shows every column, uses the full width next to the sidebar, and keeps edit, duplicate and delete reachable without scrolling sideways.

**Architecture:** All table changes live in `components/finance-table.tsx` (`DesktopRow` and the header). The "Acciones" column becomes a glass bar inside the sticky "Cantidad" cell. The 1152 px page limit is lifted for `/records` with a `has-[]` variant on `<main>` in `app/layout.tsx`, switched on by a marker attribute on the records page.

**Tech Stack:** Next.js 16, React, Tailwind CSS 4, Jest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-records-table-width-design.md`

## Global Constraints

- Mobile (below 768 px, `useIsDesktop() === false`) does not change.
- Other pages keep `max-w-6xl`.
- Column order: checkbox, Qué, Tipo, Accion, Plataforma pago, Quién, Nota, Comercio, Etiquetas, Dato, Fecha, Cantidad. No "Acciones" column.
- No column is hidden by window width (drop every `hidden xl:table-cell` / `2xl:table-cell`).
- Action buttons keep their accessible names: `Editar entrada <id>`, `Duplicar entrada <id>`, `Eliminar entrada <id>`. E2E specs click them by these names.
- The action bar uses the existing `.glass` utility from `app/globals.css`, with `border border-hairline` and a pill shape (`rounded-full`).
- The action bar hides with `opacity-0`, never `hidden`/`invisible`, so Playwright's hover-then-click keeps working, as it does today.
- Commits follow AGENTS.md: `feat(records): ...`, scope mandatory, one logical change each.

## Review Focus

- A record with many or long tags: the row height must not grow. At most 2 chips, then a `+N` chip whose `title` lists the rest; each chip truncates.
- Sticky cells over scrolled content: the pinned "Qué" and "Cantidad" cells need an opaque background in normal, hover and selected states, or text from the middle columns shows through them.
- Tablet landscape (768–1024 px) also gets the table: the pinned "Qué" cell must stay narrow (`max-w-[220px]`), so the middle columns still have room to scroll.
- Keyboard: tabbing onto a row's buttons must show the bar (`group-focus-within`), not only mouse hover.
- A click on a tag chip must follow the link, not open the row's detail sheet (`stopPropagation`).

---

### Task 1: Etiquetas and Dato columns, every column always shown

**Files:**

- Modify: `components/finance-table.tsx` (header around lines 380–430, `DesktopRow` around 550–640, `TableRowsSkeleton columns`)
- Test: `__tests__/components/finance-table.test.tsx`

**Interfaces:**

- Consumes: `TagChip`, `tagHref` from `@/components/tag-chip`; `formatDato` from `@/lib/entries/dato`.
- Produces: `function rowDato(entry: Entry): string | null` in `components/records/record-format.ts`. It returns the `formatDato` text and `Pago N`, joined by `·`, or `null` when both are empty.

- [ ] **Step 1: Write the failing tests** in `finance-table.test.tsx`:

```tsx
it('renders the Etiquetas and Dato headers', async () => {
  render(<FinanceTable />);
  expect(await screen.findByText('Etiquetas')).toBeInTheDocument();
  expect(screen.getByText('Dato')).toBeInTheDocument();
});

it('shows the dato and payment number in their own cell, not in Nota', async () => {
  render(<FinanceTable />);
  expect(await screen.findByText('3 kg · Pago 12')).toBeInTheDocument();
  expect(screen.getByText('Nómina de enero').textContent).toBe(
    'Nómina de enero',
  );
});

it('shows two tag chips as links, then +N', async () => {
  (getFinanceEntries as jest.Mock).mockResolvedValue({
    ...mockEntries,
    data: [
      { ...mockEntries.data[0], tags: ['piso', 'compartido', 'bcn', 'regalo'] },
    ],
  });
  render(<FinanceTable />);
  expect(await screen.findByRole('link', { name: 'piso' })).toHaveAttribute(
    'href',
    '/records?tag=piso',
  );
  expect(screen.getByRole('link', { name: 'compartido' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'bcn' })).not.toBeInTheDocument();
  expect(screen.getByText('+2')).toHaveAttribute('title', 'bcn, regalo');
});

it('does not open the detail sheet when a tag chip is clicked', async () => {
  (getFinanceEntries as jest.Mock).mockResolvedValue({
    ...mockEntries,
    data: [{ ...mockEntries.data[0], tags: ['piso'] }],
  });
  render(<FinanceTable />);
  fireEvent.click(await screen.findByRole('link', { name: 'piso' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
```

Delete the old test `shows the dato and the payment number in the Nota cell`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test -- __tests__/components/finance-table.test.tsx`
Expected: the 4 new tests FAIL ("Unable to find an element with the text: Etiquetas", and so on).

- [ ] **Step 3: Implement**
  - Add `rowDato` to `record-format.ts` and use it in `DesktopRow` for the new Dato cell (`num whitespace-nowrap px-3 text-subtle`). Remove `noteExtras`, so the Nota cell renders only `entry.detalle1`.
  - Add `<PlainHead>Etiquetas</PlainHead>` and `<PlainHead>Dato</PlainHead>` after "Comercio" (not sortable). Add the matching cells.
  - Etiquetas cell: a `flex gap-1` with the first 2 tags as `<TagChip tag href={tagHref(tag)} />`, and when there are more, a plain `<span title={rest.join(', ')}>+{rest.length}</span>` styled like the chip. Put `onClick={stop}` on the cell. Cap each chip at `max-w-[120px]`.
  - Remove `hidden xl:table-cell` and `hidden ... 2xl:table-cell` from the Quién, Nota and Comercio heads and cells.
  - Free-text cells (Qué button, Nota, Comercio, Plataforma pago) keep `truncate` and get `title={value}`. Widen them: Qué `max-w-[220px]`, Nota `max-w-[240px]`, Comercio `max-w-[180px]`.
  - Set `TableRowsSkeleton columns` to the new column count. Read `components/table-skeleton.tsx` to see how it counts.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test -- __tests__/components/finance-table.test.tsx`
Expected: PASS, the existing tests included.

- [ ] **Step 5: Commit**

```bash
git add components/finance-table.tsx components/records/record-format.ts __tests__/components/finance-table.test.tsx
git commit -m "feat(records): show tags and dato as table columns and stop hiding columns"
```

### Task 2: Glass action bar and pinned edges

**Files:**

- Modify: `components/finance-table.tsx` (header, `DesktopRow`, `RowAction`)
- Test: `__tests__/components/finance-table.test.tsx`, `e2e/home.spec.ts`

**Interfaces:**

- Consumes: the Task 1 header and row.
- Produces: no "Acciones" header. The three `RowAction` buttons render inside the Cantidad `<td>`.

- [ ] **Step 1: Write the failing tests**
  - In `finance-table.test.tsx`, replace `expect(screen.getByText('Acciones'))...` with `expect(screen.queryByText('Acciones')).not.toBeInTheDocument();`. Add:

```tsx
it('keeps the row actions inside the amount cell', async () => {
  render(<FinanceTable />);
  const edit = await screen.findByRole('button', { name: 'Editar entrada 1' });
  expect(edit.closest('td')).toHaveTextContent('1000');
  expect(
    screen.getByRole('button', { name: 'Duplicar entrada 1' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Eliminar entrada 1' }),
  ).toBeInTheDocument();
});
```

(Check how the amount is formatted in the cell: use the text `RecordAmount` renders for 1000.)

- In `e2e/home.spec.ts`, replace the `columnheader 'Acciones'` assertion with `columnheader 'Etiquetas'`. Add a test at the default 1280 px viewport:

```ts
test('row actions are reachable without scrolling sideways', async ({
  page,
}) => {
  await page.goto('/records');
  const row = page.getByRole('row').nth(1);
  await row.hover();
  const edit = row.getByRole('button', { name: /Editar entrada/ });
  await expect(edit).toBeVisible();
  const scroller = page.locator('table').locator('..');
  const [btn, box] = [await edit.boundingBox(), await scroller.boundingBox()];
  expect(btn!.x + btn!.width).toBeLessThanOrEqual(box!.x + box!.width);
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(0);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test -- __tests__/components/finance-table.test.tsx`
Expected: FAIL. "Acciones" is still present, and the edit button's `td` is not the amount cell.

- [ ] **Step 3: Implement**
  - Remove the Acciones `PlainHead` and the last `<td>` of `DesktopRow`.
  - Make the Cantidad head and cell `sticky right-0 z-10`, and the checkbox and Qué heads and cells `sticky left-0` / `left-12` (the checkbox column is `w-12`). Give each sticky cell an opaque background that follows the row: `bg-surface group-hover:bg-surface-2 group-data-[state=selected]:bg-surface-2`. Change the row's own hover to an opaque colour too, so the pinned cells and the middle columns match. Add a left hairline shadow on the Cantidad cell (`shadow-[-1px_0_0_var(--hairline)]` or the token in `globals.css`).
  - The Cantidad `<td>` gets `relative`. Inside it, after the amount, the bar: `<div className="glass absolute inset-y-1.5 right-2 flex items-center gap-0.5 rounded-full border border-hairline px-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" onClick={stop}>` holding the three `RowAction`s. Make `RowAction` round (`rounded-full`) so it fits the pill.
  - Read `components/table-skeleton.tsx` and drop its Acciones column if it has one.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test -- __tests__/components/finance-table.test.tsx`
Expected: PASS.
Run: `pnpm test:e2e -- e2e/home.spec.ts e2e/delete.spec.ts e2e/create-edit.spec.ts`. It needs the local Docker DB: `pnpm db:start && pnpm db:reset`.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/finance-table.tsx components/table-skeleton.tsx __tests__/components/finance-table.test.tsx e2e/home.spec.ts
git commit -m "feat(records): replace the actions column with a floating glass bar on hover"
```

### Task 3: Full-width records page

**Files:**

- Modify: `app/layout.tsx:56`, `app/records/page.tsx`, `app/records/loading.tsx`
- Test: `e2e/home.spec.ts`

**Interfaces:**

- Produces: the attribute `data-wide-page` on the records page root. `<main>` drops its max width when it contains that attribute.

- [ ] **Step 1: Write the failing e2e test** in `e2e/home.spec.ts`:

```ts
test('records table uses the full width on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/records');
  const box = await page.locator('table').locator('..').boundingBox();
  expect(box!.width).toBeGreaterThan(1500);
  expect(
    await page
      .locator('table')
      .locator('..')
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});

test('other pages keep the narrow layout', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/dashboard');
  const main = await page.locator('main').boundingBox();
  expect(main!.width).toBeLessThanOrEqual(1152);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:e2e -- e2e/home.spec.ts -g "full width|narrow layout"`
Expected: the first test FAILS (the width is about 1086), and the second PASSES.

- [ ] **Step 3: Implement**
  - `app/layout.tsx`: add `has-[[data-wide-page]]:max-w-none` to `<main>`.
  - `app/records/page.tsx`: wrap the returned fragment in `<div data-wide-page>`.
  - `app/records/loading.tsx`: add `data-wide-page` to its root `div`, so the skeleton has the same width and nothing jumps.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test:e2e -- e2e/home.spec.ts`
Expected: PASS.
Run: `pnpm lint && pnpm typecheck && pnpm test`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add app/layout.tsx app/records/page.tsx app/records/loading.tsx e2e/home.spec.ts
git commit -m "feat(records): let the records page use the full width on desktop"
```

**Note for every task:** `next dev` appends a block to `AGENTS.md` when it starts. Run `git checkout -- AGENTS.md` before each commit.
