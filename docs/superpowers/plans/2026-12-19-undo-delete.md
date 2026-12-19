# Undo for Record Deletes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deleted record can be brought back for 8 seconds, the toast names it, and deleting several records asks first.

**Architecture:** A new hook, `usePendingDelete`, holds one batch of ids that are "deleted on screen but not yet on the server". It owns an 8-second timer and the undo toast. The records table never removes a row optimistically any more: it hides the rows whose ids are pending, and removes them from its state only after the server delete succeeds. Undo just empties the pending batch, so the row reappears in place.

**Tech Stack:** Next.js (App Router) client components, React 19, Radix toast (`components/ui/toast.tsx`, `hooks/use-toast.ts`), Radix dialog (`components/ui/dialog.tsx`), Jest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-undo-delete-design.md`

> **Executed 2026-12-19.** Browser testing changed two decisions below: a
> waiting delete now survives a page change instead of being sent on unmount,
> and it goes through a new `DELETE /api/entries` route instead of the server
> actions. See "Changed after testing" in the design.

## Global Constraints

- No database change and no change to `lib/actions.ts` or `lib/entries/repo.ts`.
- Undo window: one constant, `UNDO_WINDOW_MS = 8000`.
- UI copy is Spanish, exactly: `Registro eliminado`, `${n} registros eliminados`, `Deshacer`, `¿Eliminar ${n} registros?` (`¿Eliminar 1 registro?` for one), `Cancelar`, `Eliminar`.
- Toast description for one record: `${entry.que} · ${formatCurrency(entry.cantidad)} · ${formatDate(entry.fecha)}` (formatters from `lib/utils.ts`).
- The trash icon stays in the table rows. The detail sheet keeps its own confirm step.
- Out of scope: captures, crypto, caja fuerte, recurring, API keys, merchants.
- Do not change `hooks/use-toast.ts`. The hook's own timer decides when the delete runs, not the toast closing.
- Commits follow `AGENTS.md`: conventional, scope mandatory (`entries`), no `--no-verify`. Use pnpm, never npm.
- Before each commit: `pnpm check` and the task's Jest files pass.

## Review Focus

1. A second delete while the first is still waiting: the first must be deleted on the server at once, not lost (the app shows one toast at a time). Test in Task 1.
2. Leaving the records page inside the app during the wait: the pending delete must still reach the server. Test in Task 1 (unmount).
3. The table reloads from the server during the wait (sort, filter, page): the pending row must stay hidden. Test in Task 2.
4. The server delete fails after the wait: the row comes back and an error toast shows; no "eliminado" row stays hidden for ever. Test in Task 2.
5. "Select all" while a row is hidden: the hidden row must not be selected, and the "N seleccionados" count and the footer total must match what is on screen. Test in Task 3.

---

### Task 1: `usePendingDelete` hook

**Files:**

- Create: `hooks/use-pending-delete.tsx`
- Test: `__tests__/hooks/use-pending-delete.test.tsx`

**Interfaces:**

- Consumes: `useToast` from `@/hooks/use-toast`, `ToastAction` from `@/components/ui/toast`.
- Produces:

```ts
export const UNDO_WINDOW_MS = 8000;

export function usePendingDelete(options: {
  /** Deletes on the server. Rejects when it fails. */
  commit: (ids: string[]) => Promise<void>;
  onCommitted: (ids: string[]) => void;
  onFailed: (ids: string[], error: unknown) => void;
}): {
  /** Ids hidden on screen and not yet deleted on the server. */
  pendingIds: ReadonlySet<string>;
  schedule: (
    ids: string[],
    message: { title: string; description?: string },
  ) => void;
};
```

Behaviour the tests pin:

- `schedule` puts the ids in `pendingIds`, starts a timer of `UNDO_WINDOW_MS`, and calls `toast({ title, description, duration: Infinity, action })`, where `action` is `<ToastAction altText="Deshacer" onClick={undo}>Deshacer</ToastAction>`.
- When the timer fires: dismiss the toast (the `dismiss` that `toast()` returned), call `commit(ids)`. On success call `onCommitted(ids)`; on failure call `onFailed(ids, error)`. In both cases the ids leave `pendingIds` afterwards (after `onCommitted`/`onFailed`, so a row never flashes back before the caller removed it).
- Undo (the toast action): cancel the timer, empty `pendingIds`, no `commit` call.
- `schedule` while a batch is pending: commit the old batch at once (same success/failure handling), then start the new one.
- Unmount while a batch is pending: call `commit(ids)` at once; do not call `onCommitted`/`onFailed` (nobody is listening).
- `commit`, `onCommitted` and `onFailed` are read at the moment they are called, so the caller may pass new functions on every render.

- [ ] **Step 1: Write the failing tests**

Use `renderHook` and `jest.useFakeTimers()`. Mock `@/hooks/use-toast` so `useToast()` returns `{ toast: mockToast }`, with `mockToast` returning `{ dismiss: mockDismiss }`. Read the undo callback from `mockToast.mock.calls[0][0].action.props.onClick`.

```tsx
it('hides the ids, shows an undo toast, and commits after the window', async () => {
  // schedule(['1'], { title: 'Registro eliminado', description: 'Salario' })
  expect(result.current.pendingIds.has('1')).toBe(true);
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Registro eliminado',
      description: 'Salario',
      duration: Infinity,
    }),
  );
  expect(commit).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
  });
  expect(commit).toHaveBeenCalledWith(['1']);
  expect(onCommitted).toHaveBeenCalledWith(['1']);
  expect(mockDismiss).toHaveBeenCalled();
  expect(result.current.pendingIds.size).toBe(0);
});

it('undo brings the ids back and never commits', async () => {
  // schedule, call the action's onClick, advance past the window
  expect(result.current.pendingIds.size).toBe(0);
  expect(commit).not.toHaveBeenCalled();
});

it('reports a failed commit and releases the ids', async () => {
  // commit rejects with new Error('db down')
  expect(onFailed).toHaveBeenCalledWith(['1'], expect.any(Error));
  expect(onCommitted).not.toHaveBeenCalled();
  expect(result.current.pendingIds.size).toBe(0);
});

it('commits the waiting batch at once when a second delete starts', async () => {
  // schedule(['1']), then schedule(['2']) with no timer advance
  expect(commit).toHaveBeenCalledWith(['1']);
  expect(result.current.pendingIds.has('2')).toBe(true);
  // advance the window: commit also called with ['2']
});

it('commits the waiting batch when the component unmounts', () => {
  // schedule(['1']), unmount()
  expect(commit).toHaveBeenCalledWith(['1']);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm jest __tests__/hooks/use-pending-delete.test.tsx`
Expected: FAIL, module `@/hooks/use-pending-delete` not found.

- [ ] **Step 3: Implement `usePendingDelete` in `hooks/use-pending-delete.tsx`**

Start the file with `'use client';`. Keep the batch (`ids`, timer id, toast `dismiss`) in a ref and mirror the ids into state for `pendingIds`. Keep the latest `options` in a ref updated in an effect (the lint rules reject writing a ref during render).

- [ ] **Step 4: Run the tests and the checks**

Run: `pnpm jest __tests__/hooks/use-pending-delete.test.tsx && pnpm check`
Expected: 5 tests pass; check is clean.

- [ ] **Step 5: Commit**

```bash
git add hooks/use-pending-delete.tsx __tests__/hooks/use-pending-delete.test.tsx
git commit -m "feat(entries): add a pending delete that can be undone"
```

---

### Task 2: Single delete in the records table uses the pending delete

**Files:**

- Modify: `components/finance-table.tsx` (`handleDelete` at ~201-231, every read of `entries.data` / `entries.totalItems` used for display)
- Modify: `__tests__/components/finance-table.test.tsx` (tests "deletes an entry with optimistic UI update" and "restores the row and reports it when the server delete fails")
- Modify: `e2e/delete.spec.ts`

**Interfaces:**

- Consumes: `usePendingDelete`, `UNDO_WINDOW_MS` from Task 1.
- Produces (inside `finance-table.tsx`, used by Task 3):
  - `const { pendingIds, schedule } = usePendingDelete({ commit, onCommitted, onFailed })`
  - `visibleEntries: Entry[]`: `entries.data` without the pending ids. Every place that renders rows, counts them, or selects them uses this, not `entries.data`.
  - `visibleTotal: number`: `Math.max(0, entries.totalItems - pendingIds.size)`, passed where `entries.totalItems` is shown.

What changes:

- `commit(ids)`: when not signed in (`!session?.user.id`) throw; one id calls `deleteEntry` with `entryId`; several ids call `deleteManyEntries` with `ids` joined by `,`.
- `onCommitted(ids)`: remove those ids from `entries.data` and lower `totalItems` by `ids.length`.
- `onFailed(ids)`: `console.error`, then toast `{ title: ids.length === 1 ? 'Error al eliminar la entrada' : 'Error al eliminar las entradas', variant: 'destructive' }`. No refetch is needed: the rows were never removed from state.
- `handleDelete(id)`: find the entry in `entries.data`, drop the id from `selectedIds`, close the detail sheet (`setDetail(null)`), and call `schedule([id], { title: 'Registro eliminado', description })` with the description format from Global Constraints. It no longer touches `entries` and no longer calls `deleteEntry` itself.

- [ ] **Step 1: Rewrite the two existing delete tests and add two**

In this file `mockToast` must now return `{ dismiss: jest.fn() }`. Use `jest.useFakeTimers()` in the delete tests (restore real timers after each). Build the expected description from mock entry 1 with `formatCurrency` and `formatDate`, not a typed string (the currency format contains a non-breaking space).

```tsx
it('hides the row, names it in an undo toast, and deletes after the window', async () => {
  // click 'Eliminar entrada 1'
  expect(screen.queryByText('Salario')).not.toBeInTheDocument();
  expect(deleteEntry).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Registro eliminado',
      description: expectedDescription, // que · amount · date of entry 1
    }),
  );
  await act(async () => {
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
  });
  expect(deleteEntry).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Salario')).not.toBeInTheDocument();
});

it('brings the row back in place when Deshacer is clicked', async () => {
  // click delete, call mockToast.mock.calls.at(-1)[0].action.props.onClick, advance the window
  expect(screen.getByText('Salario')).toBeInTheDocument();
  expect(deleteEntry).not.toHaveBeenCalled();
});

it('restores the row and reports it when the server delete fails', async () => {
  // deleteEntry rejects; click delete; advance the window
  expect(mockToast).toHaveBeenCalledWith({
    title: 'Error al eliminar la entrada',
    variant: 'destructive',
  });
  expect(await screen.findByText('Salario')).toBeInTheDocument();
});

it('keeps a pending row hidden when the table reloads', async () => {
  // click delete on entry 1, then click a sortable column header so
  // getFinanceEntries runs again and returns entry 1 again
  expect(screen.queryByText('Salario')).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm jest __tests__/components/finance-table.test.tsx`
Expected: the four tests above FAIL (delete is still immediate, toast has no description).

- [ ] **Step 3: Change `components/finance-table.tsx` as described under "What changes"**

Replace display reads of `entries.data` with `visibleEntries` (desktop table, mobile list, `allSelected`, `toggleAll`, empty-state check) and `entries.totalItems` with `visibleTotal`.

- [ ] **Step 4: Update `e2e/delete.spec.ts`**

Keep the existing test (the row count still drops right after the click). Add:

```ts
test('should bring the entry back with Deshacer', async ({ page }) => {
  // goto /records, count 'Eliminar entrada' buttons, click the first
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(
    page.getByRole('button', { name: /Eliminar entrada/ }),
  ).toHaveCount(initialDeleteCount);
});
```

- [ ] **Step 5: Run the tests and the checks**

Run: `pnpm jest __tests__/components/finance-table.test.tsx __tests__/hooks/use-pending-delete.test.tsx && pnpm check`
Expected: all pass. The bulk-delete test in this file still passes unchanged (Task 3 rewrites it).
If a local database is running (`docs/local-database.md`), also run `pnpm test:e2e e2e/delete.spec.ts`; otherwise CI runs it.

- [ ] **Step 6: Commit**

```bash
git add components/finance-table.tsx __tests__/components/finance-table.test.tsx e2e/delete.spec.ts
git commit -m "feat(entries): let a deleted record be undone and name it in the toast"
```

---

### Task 3: Ask before deleting the selected records, with the same undo

**Files:**

- Modify: `components/finance-table.tsx` (`handleBulkDelete` at ~256-289, the `<form action={handleBulkDelete}>` at ~354)
- Modify: `__tests__/components/finance-table.test.tsx` (test "keeps the selected rows and reports it when a bulk delete fails", new tests)

**Interfaces:**

- Consumes: `schedule`, `visibleEntries`, `visibleTotal` from Task 2; `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter` from `@/components/ui/dialog`.
- Produces: nothing for later tasks.

What changes:

- The "Eliminar seleccionados" button becomes `type="button"` and opens a dialog. Remove the `<form>` and the hidden `ids` input.
- Dialog: title `¿Eliminar ${n} registros?` (`¿Eliminar 1 registro?` when n is 1), description `Podrás deshacerlo durante unos segundos.`, buttons `Cancelar` (secondary, focused first, same `autoFocus` pattern and lint comment as `components/records/record-detail-sheet.tsx:197`) and `Eliminar` (destructive).
- `Eliminar` closes the dialog, clears `selectedIds`, and calls `schedule(ids, { title })` with title `Registro eliminado` for one id and `${n} registros eliminados` for more. For one id also pass the description, as in Task 2.
- Delete `handleBulkDelete`; `commit`/`onCommitted`/`onFailed` from Task 2 already handle several ids.

- [ ] **Step 1: Write the failing tests**

```tsx
it('asks before deleting the selected rows and cancels safely', async () => {
  // select all, click 'Eliminar entradas seleccionadas'
  expect(await screen.findByText('¿Eliminar 2 registros?')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  // click Cancelar
  expect(screen.getByText('Salario')).toBeInTheDocument();
  expect(deleteManyEntries).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
});

it('deletes the selected rows after confirming, with one undo for all', async () => {
  // select all, open dialog, click the dialog's 'Eliminar'
  expect(screen.queryByText('Salario')).not.toBeInTheDocument();
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ title: '2 registros eliminados' }),
  );
  await act(async () => {
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
  });
  const form = (deleteManyEntries as jest.Mock).mock.calls[0][0] as FormData;
  expect(form.get('ids')).toBe('1,2');
});

it('brings the rows back and reports it when a bulk delete fails', async () => {
  // deleteManyEntries rejects; confirm; advance the window
  expect(mockToast).toHaveBeenCalledWith({
    title: 'Error al eliminar las entradas',
    variant: 'destructive',
  });
  expect(await screen.findByText('Salario')).toBeInTheDocument();
});

it('does not select a row that is waiting to be deleted', async () => {
  // delete entry 1 with the row icon, then click 'Seleccionar todas las filas'
  expect(screen.getByText('1 seleccionados')).toBeInTheDocument();
});
```

`mockEntries` in this file has two entries, ids `1` and `2`. The last test replaces the old "keeps the selected rows…" test's coverage of selection.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm jest __tests__/components/finance-table.test.tsx`
Expected: the four tests FAIL (no dialog; bulk delete is immediate).

- [ ] **Step 3: Implement the dialog and remove `handleBulkDelete`**

- [ ] **Step 4: Run everything**

Run: `pnpm test && pnpm check && pnpm knip`
Expected: all pass, no unused exports reported.

- [ ] **Step 5: Commit**

```bash
git add components/finance-table.tsx __tests__/components/finance-table.test.tsx
git commit -m "feat(entries): ask before deleting the selected records"
```
