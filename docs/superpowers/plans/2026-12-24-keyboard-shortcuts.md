# Keyboard Shortcuts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A record can be added, corrected and saved without the mouse, and a few keys move around the app and act on a row.

**Architecture:** One `keydown` listener on `window` (`KeyboardShortcuts`, mounted in the layout) finds a button by its mark, `data-shortcut="save"` for example, and clicks it. So disabled states, validation, `confirm()` and the undo toast keep working untouched. Small helpers next to it answer the hard questions: which window is on top, is the person typing, which row has the focus. The forms, the list field and the quick-add window get their own fixes for focus and Tab order.

**Tech Stack:** Next.js 16 (App Router), React 19, Radix dialog / popover, cmdk, react-hook-form, Tailwind 4 (`pointer-coarse:`), Jest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-keyboard-shortcuts-design.md`

**Two parts, two draft pull requests.** Part 1 (Tasks 1 to 7) is record entry, on `feat/keyboard-record-entry`. Part 2 (Tasks 8 to 12) is moving and acting, on a second branch that starts from Part 1's branch. Part 1 is useful alone.

## Global Constraints

- No new dependency, no database change, no API change.
- Existing roles, names and labels of controls stay as they are; the browser tests find them by name. A hint inside a button is `aria-hidden`.
- Marks, spelled exactly: `data-shortcut="save|search|edit|duplicate|delete|page-prev|page-next|undo"`, `data-shortcut-row`, `data-first-field`, `data-shortcuts="off"`. Never `save` on a button that deletes.
- UI copy is Spanish, exactly as quoted in the tasks.
- Compare `event.key.toLowerCase()`, never `event.code`. Call `preventDefault` only when the key found something to do.
- Phone or tablet = `(pointer: coarse)`, the main pointer is a finger. Everything else is a computer: also one without a mouse, the browsers in CI, and jsdom, which has no `matchMedia`.
- These Tab stops get an explicit `tabIndex={0}`, because Safari skips plain buttons: list fields, the type selectors, the chip rows, "Añadir nota", and the save buttons.
- `components/ui` imports only other `ui` files, `@/lib/utils` and `@/config` (`pnpm depcruise` checks it).
- Unit tests use `fireEvent`; `@testing-library/user-event` is not installed. jsdom has no `ResizeObserver` and no `scrollIntoView`: stub them in the test files that need them.
- Commits follow `AGENTS.md`: conventional, scope mandatory, no `--no-verify`. Use pnpm. Before each commit: `pnpm check` and the task's Jest files pass.
- At the end of each part: `pnpm test`, `pnpm knip`, `pnpm test:e2e`.
- `next dev` rewrites `AGENTS.md`. Restore it with `git checkout -- AGENTS.md` before a commit.
- The repository is public: only made-up data in tests and pictures.

## Review Focus

1. Letters typed in a field, on a closed list or on a button inside a form never open a window or leave the page. "ga" on the Gasto button of a half-corrected record stays there. Tests in Tasks 6 and 8.
2. `⌘↵` twice, held down, or pressed again while the next page loads stores one record. Tests in Task 1.
3. With a window open, no key acts on the page behind: `⌫` in Nuevo registro erases a digit and deletes no row. Test in Task 10.
4. Spanish and German keyboards and Caps Lock: `/` and `?` arrive with Shift, `N` arrives as a capital. Tests in Tasks 6, 11 and 12.
5. The marked row goes away (deleted, confirmed): the same key pressed again does nothing, and `↓` goes to the row that took its place. Tests in Tasks 9 and 10.

## File Structure

| New file                                      | What it is responsible for                                          |
| --------------------------------------------- | ------------------------------------------------------------------- |
| `components/shortcuts/keyboard-shortcuts.tsx` | The one listener: which key does what                               |
| `components/shortcuts/targets.ts`             | The window on top, the marked button, "is the person typing?"       |
| `components/shortcuts/reached-with-keys.ts`   | Was the last move made with the keys or with a click                |
| `components/shortcuts/move-with-arrows.ts`    | Arrow keys inside one row of choices                                |
| `components/shortcuts/first-field.ts`         | Where the cursor starts in a window                                 |
| `components/shortcuts/save-hint.tsx`          | The small `⌘↵` on save buttons                                      |
| `components/shortcuts/rows.ts`                | The marked row: move, remember the place, press its buttons         |
| `components/shortcuts/shortcuts-window.tsx`   | The window "Atajos de teclado"                                      |
| `components/shortcuts/shortcut-events.ts`     | `openShortcuts()`, same pattern as `components/ai/chat-events.ts`   |
| `config/shortcuts.ts`                         | The letters after `G`                                               |
| `hooks/use-entries-changed.ts`                | "A record was added": quick add says it, the Registros list listens |
| `e2e/keyboard.spec.ts`                        | The flows in a real browser                                         |

---

# Part 1: record entry

### Task 1: ⌘↵ saves in every form, once

**Files:**

- Create: `components/shortcuts/targets.ts`, `components/shortcuts/keyboard-shortcuts.tsx`
- Modify: `app/layout.tsx:63` (mount next to `<ChatWidget />`)
- Modify (mark the save button): `components/finance-form.tsx:865`, `components/recurring/record-form.tsx:371`, `components/crypto/crypto-transaction-form.tsx:653`, `components/safebox/safebox-movement-form.tsx:219`, `components/safebox/safebox-count-form.tsx:175` and `:248`, `components/ai/QuickEntryBar.tsx:218`, the last button of `components/quick-add/quick-add-sheet.tsx`
- Modify: `components/quick-add/quick-add-sheet.tsx:359` (its own key handler) and the input in `ChipRow`
- Test: `__tests__/components/shortcuts/keyboard-shortcuts.test.tsx`, `__tests__/components/finance-form-fields.test.tsx`

**Interfaces:**

- Produces:

```ts
// targets.ts
type ShortcutName =
  | 'save'
  | 'search'
  | 'edit'
  | 'duplicate'
  | 'delete'
  | 'page-prev'
  | 'page-next'
  | 'undo';
/** The window on top, or null. */
export function openWindow(): HTMLElement | null;
/** The marked button: in the window on top if there is one, else on the page. */
export function findTarget(name: ShortcutName): HTMLElement | null;

// keyboard-shortcuts.tsx
export function KeyboardShortcuts(): null;
```

Decisions:

- A window is the last `[role="dialog"][data-state="open"]` that is not inside `[data-radix-popper-content-wrapper]`. The Asistente panel has no `data-state`, so it is not one.
- The listener exists only while `useSession()` has a session.
- `⌘↵` / `Ctrl+↵` without Shift or Alt: skip when the focus is inside `a[href]` or `[data-shortcuts="off"]`. If a save button exists: `preventDefault()`, ignore `event.repeat`, then find it again and click it in `setTimeout(…, 0)`. The wait lets a picked option, a typed tag or a new category name land first. `defaultPrevented` does not stop a save.
- Quick add's own handler returns first when `e.defaultPrevented`, `e.metaKey`, `e.ctrlKey` or `e.altKey`. The "Otra" input then no longer needs `stopPropagation()`; remove it.
- Full form: a `saved` state, set just before `router.push(returnTo)`; the button is `disabled={isSubmitting || saved}`.

- [ ] **Step 1: Write the failing listener tests**

Mock `next-auth/react`. Use fake timers and `press(el, init)` = `fireEvent.keyDown` plus `act(() => jest.runAllTimers())`.

```tsx
it.each([{ metaKey: true }, { ctrlKey: true }])('presses the save button', (mod) => {
  // <form><input aria-label="Nota" /><button type="button" data-shortcut="save" onClick={save} /></form>
  press(screen.getByLabelText('Nota'), { key: 'Enter', ...mod });
  expect(save).toHaveBeenCalledTimes(1);
});
it('stops the browser from sending the form as well', () => {
  // fireEvent.keyDown returns false after preventDefault()
  expect(fireEvent.keyDown(note, { key: 'Enter', metaKey: true })).toBe(false);
});
it('counts a key that is held down once', () => {
  press(note, { key: 'Enter', metaKey: true });
  press(note, { key: 'Enter', metaKey: true, repeat: true });
  expect(save).toHaveBeenCalledTimes(1);
});
it('waits for what the key did in the field', () => {
  // the input handles Enter itself: preventDefault() and setTag('gasolina')
  press(tagInput, { key: 'Enter', metaKey: true });
  expect(save).toHaveBeenCalledWith('gasolina');
});
it('presses only the button of the open window', () => {
  // page button and <div role="dialog" data-state="open"> with its own button
  expect(savePage).not.toHaveBeenCalled();
  expect(saveWindow).toHaveBeenCalledTimes(1);
});
it('leaves a focused link and the Asistente alone', () => { … expect(save).not.toHaveBeenCalled(); });
it('does nothing when nobody is signed in', () => { … expect(save).not.toHaveBeenCalled(); });
```

- [ ] **Step 2: Write the failing form tests** in `finance-form-fields.test.tsx`

```tsx
it('keeps the button off after a save, until the next page is there', async () => {
  await renderForm(<FinanceForm />);
  fillNewEntry();
  await create();
  await act(async () => {}); // the save has ended; the old page is still on screen
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
});
it('turns the button on again when the save failed', async () => {
  createMock.mockRejectedValueOnce(new Error('offline'));
  // fill, create()
  expect(
    await screen.findByText(/No se ha podido guardar/),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
});
```

- [ ] **Step 3: Run them.** `pnpm test __tests__/components/shortcuts __tests__/components/finance-form-fields.test.tsx`. Expected: the listener file fails (module not found), "keeps the button off" fails, the rest passes.
- [ ] **Step 4: Fix the form.** Same command: both form tests pass. Commit: `fix(entries): keep the save button off until the next page opens`
- [ ] **Step 5: Add `targets.ts` and the listener, mount it, mark the buttons, change quick add.** Same command: all pass.
- [ ] **Step 6: Commit.** `feat(ui): save any form with Cmd+Enter`

---

### Task 2: Lists open on the saved option, by typing, and take the cursor when missing

**Files:**

- Modify: `components/ui/combobox.tsx`, `components/finance-form.tsx` (the Combobox fields)
- Test: create `__tests__/components/ui/combobox.test.tsx`; extend `finance-form-fields.test.tsx`

**Interfaces:**

- Produces: `Combobox` accepts `ref?: React.Ref<HTMLButtonElement>`, given to its button.

Decisions:

- `<Command defaultValue={value}>`: cmdk then starts on the saved option.
- On the closed button: one printable character (no Cmd, Ctrl, Alt; not Space) opens the list with that character as the search. A second one typed before the search field has the focus is added. `ArrowDown` opens the list.
- `PopoverContent onOpenAutoFocus`: `preventDefault()`, focus the search field, caret at the end. Radix would select the text, and the next letter would replace the first.
- `⌘↵` in a list where no arrow was pressed and nothing was typed: `preventDefault()` in `onKeyDown` of `<Command>` (cmdk then does nothing) and close. After a move or a search, cmdk takes the highlighted option as today.
- `finance-form.tsx` passes `ref={field.ref}` to each Combobox, so react-hook-form can focus the first wrong field.

- [ ] **Step 1: Write the failing tests**

```tsx
// options: ['Salario', 'Vivienda', 'Comida'], value 'Vivienda'
it('opens on the saved option, so Enter changes nothing', () => {
  // click the button, then Enter in the search field
  expect(onChange).not.toHaveBeenCalledWith('Salario');
});
it('opens with the typed letter as the search', () => {
  fireEvent.keyDown(field, { key: 'c' });
  expect(screen.getByPlaceholderText('Buscar...')).toHaveValue('c');
  expect(screen.getAllByRole('option')).toHaveLength(2); // Comida, and Crear "c"
});
it('keeps a second letter typed at once', () => {
  fireEvent.keyDown(field, { key: 'c' });
  fireEvent.keyDown(field, { key: 'o' });
  expect(screen.getByPlaceholderText('Buscar...')).toHaveValue('co');
});
it('does not open on Cmd+C', () => { … expect(screen.queryByRole('option')).toBeNull(); });
it('picks nothing on Cmd+Enter in an untouched list, and closes it', () => {
  // value ''
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryByRole('option')).toBeNull();
});
it('takes the option you moved to on Cmd+Enter', () => {
  // value 'Vivienda', ArrowDown, then Cmd+Enter
  expect(onChange).toHaveBeenCalledWith('Comida');
});
```

In `finance-form-fields.test.tsx`, let the Combobox mock pass its `ref` on to the `<input>`:

```tsx
it('moves the cursor to the first field that is missing', async () => {
  // fillNewEntry(), then clear 'Seleccionar categoría...', click Guardar
  await waitFor(() =>
    expect(screen.getByLabelText('Seleccionar categoría...')).toHaveFocus(),
  );
  expect(createMock).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run them.** `pnpm test __tests__/components/ui/combobox.test.tsx __tests__/components/finance-form-fields.test.tsx`. Expected: the new tests fail, except "does not open on Cmd+C".
- [ ] **Step 3: Start on the saved option.** Commit: `fix(ui): open a list on the saved option`
- [ ] **Step 4: Typing, `ArrowDown`, untouched `⌘↵`.** Commit: `feat(ui): type on a closed list to search it`
- [ ] **Step 5: The `ref`.** All pass. Commit: `feat(entries): move the cursor to the field that is missing`

---

### Task 3: One Tab stop for Gasto / Ingreso / Inversión, and Tab in reading order

**Files:**

- Create: `components/shortcuts/move-with-arrows.ts`
- Modify: `components/finance-form.tsx:516-545` (type) and `:618-690` (Fecha, Hora, Quién), `components/recurring/record-form.tsx:133`
- Test: `__tests__/components/shortcuts/move-with-arrows.test.tsx`, `finance-form-fields.test.tsx`, `recurring/record-form.test.tsx`

**Interfaces:**

- Produces:

```ts
/** onKeyDown of a row of buttons. `pick` also clicks the button it moves to. */
export function moveWithArrows(
  event: React.KeyboardEvent<HTMLElement>,
  options?: { pick?: boolean },
): void;
```

Decisions:

- Items are the enabled `button`s inside `event.currentTarget`. `→` `↓` go on, `←` `↑` go back, both wrap round. Any modifier: ignored.
- The stop is the chosen radio, or the first one when nothing is chosen (a new record). In the full form that radio also gets `field.ref`, so a missing type takes the cursor.
- Quién moves before Fecha in the code. Order classes keep both layouts as they look now: Fecha `order-1 md:order-5`, Hora `order-1 md:order-6`, Quién `order-2 md:order-4`, Nota `order-3 md:order-7`, Comercio `order-3 md:order-8`, Etiquetas `order-3 md:order-9`, dato `order-3 md:order-10`.

- [ ] **Step 1: Write the failing tests**

```tsx
// finance-form-fields.test.tsx, a new entry
it('makes the type one Tab stop that the arrows change', async () => {
  const radios = screen.getAllByRole('radio');
  expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
  radios[0].focus();
  fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
  expect(radios[1]).toHaveFocus();
  expect(radios[1]).toHaveAttribute('aria-checked', 'true');
  expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
});
it('puts Quién before Fecha for Tab', async () => {
  const quien = screen.getByLabelText('Seleccionar quién pagó...'); // the Combobox mock
  const follows = quien.compareDocumentPosition(screen.getByLabelText('Fecha'));
  expect(follows & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
```

In `move-with-arrows.test.tsx`: wraps at both ends; skips a disabled button; without `pick` moves the focus and clicks nothing; `⌘→` does nothing. In `record-form.test.tsx`: `→` on Gasto calls `onChange` with the next type.

- [ ] **Step 2: Run them.** `pnpm test __tests__/components/shortcuts __tests__/components/finance-form-fields.test.tsx __tests__/components/recurring`. Expected: the new ones fail.
- [ ] **Step 3: Implement.** Same command: all pass.
- [ ] **Step 4: Look at `/new` at 390 px and 1280 px** next to the version on `main`. Expected: no visible difference.
- [ ] **Step 5: Commit.** `feat(entries): move through the record form with fewer Tab presses`

---

### Task 4: Quick add: Enter does what the focus says, arrows pick

**Files:**

- Create: `components/shortcuts/reached-with-keys.ts`
- Modify: `components/quick-add/quick-add-sheet.tsx`, `components/shortcuts/keyboard-shortcuts.tsx`
- Test: create `__tests__/components/quick-add-sheet.test.tsx`

**Interfaces:**

- Consumes: `moveWithArrows` (Task 3).
- Produces:

```ts
/** Follows clicks and keys; returns the function that stops it. KeyboardShortcuts calls it. */
export function trackInputMode(): () => void;
/** True after Tab or an arrow, false after a click. */
export function reachedWithKeys(): boolean;
```

Decisions:

- Both listeners of `trackInputMode` are on `window` in the capture phase: `pointerdown` sets false; `keydown` of Tab or an arrow sets true.
- Enter on a button with `reachedWithKeys()`: the handler returns and the browser presses the button. Every other Enter saves, as today.
- Type selector: as in Task 3, with `pick`. Chip rows: `moveWithArrows` without `pick`; the stop is the chosen chip, else the first one, else "Otra". A chosen category of another type is not at the front, so do not assume it is. After a pick, `scrollIntoView({ block: 'nearest', inline: 'nearest' })` on that chip.
- After "Otra" (Enter or Usar) its field goes away, so the cursor moves to the new chip.
- `tabIndex={-1}` on the 12 number keys and on "Borrar qué".
- Suggestions under Qué: `role="listbox"` with `aria-label="Sugerencias"`, `role="option"`, `aria-activedescendant` on the input; the pattern is `onSearchKeyDown` in `components/search-filter.tsx:280`. Nothing is highlighted until `↓`. Enter on a highlighted one: `applyQue`, `preventDefault()`, close the list, keep the cursor in Qué. Typing opens it again. `onEscapeKeyDown` of the window closes the list first.
- `pointAt(field)` also moves the cursor: the amount (`tabIndex={-1}` on `amountRef`), Qué, or the stop of the chip row.

- [ ] **Step 1: Write the failing tests**

Mock the session, the router, `@/lib/actions` and `@/hooks/use-toast`. `fetch` answers `{ tipo: ['Comida', 'Transporte', 'Ocio'], que: ['Mercadona', 'Mercado', 'Gasolina'], plataforma_pago: ['Tarjeta'], quien: ['Yo'], hints: null }`. Clear `localStorage`. Render `<KeyboardShortcuts />` beside the sheet.

```tsx
it('lets Enter press the category you reached with Tab', async () => {
  // type 7, Qué 'Cena'; Tab keydown, then focus Transporte
  expect(fireEvent.keyDown(transporte, { key: 'Enter' })).toBe(true); // left to the browser
  expect(createEntry).not.toHaveBeenCalled();
});
it('still saves with Enter after a click on a category', async () => {
  // pointerDown + click on Transporte and on Tarjeta, focus stays on Tarjeta
  fireEvent.keyDown(tarjeta, { key: 'Enter' });
  await waitFor(() => expect(createEntry).toHaveBeenCalledTimes(1));
});
it('saves a new category name with Cmd+Enter in one go', async () => {
  // Otra, type 'Regalos', Cmd+Enter in that field
  await waitFor(() =>
    expect(createEntry).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: 'Regalos' }),
    ),
  );
});
it('puts the cursor on the new category after Otra', async () => {
  // Otra, type 'Regalos', Enter
  expect(
    within(categoria).getByRole('button', { name: 'Regalos' }),
  ).toHaveFocus();
});
it('has one Tab stop per row and skips the number keys', async () => {
  expect(
    within(categoria)
      .getAllByRole('button')
      .map((b) => b.tabIndex),
  ).toEqual([0, -1, -1, -1]);
  expect(screen.getByRole('button', { name: '7' }).tabIndex).toBe(-1);
});
it('takes a suggestion with the arrows and stays in Qué', async () => {
  // Qué 'merc', ArrowDown, Enter
  expect(que).toHaveValue('Mercadona');
  expect(que).toHaveFocus();
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(createEntry).not.toHaveBeenCalled();
});
it('closes the suggestions with Esc, not the window', async () => {
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
});
it('moves the cursor to what is missing', async () => {
  // amount and Qué filled, no category: press "Falta: …"
  expect(within(categoria).getAllByRole('button')[0]).toHaveFocus();
});
```

- [ ] **Step 2: Run them.** `pnpm test __tests__/components/quick-add-sheet.test.tsx`. Expected: all fail except "still saves with Enter after a click" and "saves a new category name".
- [ ] **Step 3: The Enter rule and the Tab stops.** Commit: `fix(quick-add): let Enter press the button you reached with Tab`
- [ ] **Step 4: The suggestions and the missing field.** All pass. Commit: `feat(quick-add): pick a suggestion with the arrow keys`

---

### Task 5: The cursor starts in the first field and comes back

**Files:**

- Create: `components/shortcuts/first-field.ts`
- Modify: `components/ui/dialog.tsx`; every `onOpenAutoFocus={(event) => event.preventDefault()}`: `components/recurring-records.tsx:309` and `:329`, `components/crypto/crypto-form-sheet.tsx:62`, `components/safebox/safebox-form-sheet.tsx:80`, `components/quick-add/quick-add-sheet.tsx:404`; `components/finance-form.tsx`; `components/safebox/safebox-count-form.tsx`
- Modify (add `data-first-field`): Nombre in `record-form.tsx`, Fecha in `crypto-transaction-form.tsx`, Cantidad in `safebox-movement-form.tsx`, the amount in `quick-add-sheet.tsx`
- Test: `__tests__/components/shortcuts/first-field.test.tsx`, `__tests__/components/ui/dialog.test.tsx`, `finance-form-fields.test.tsx`

**Interfaces:**

- Produces:

```ts
// first-field.ts
/** True on a phone or tablet. */
export function isTouchScreen(): boolean;
/** For onOpenAutoFocus: the marked field on a computer (text selected), else the window itself. */
export function focusFirstField(event: Event): void;

// components/ui/dialog.tsx
/** Gives the focus back to what opened the window. DialogContent uses it; quick add too. */
export function useReturnFocus(): {
  rememberOpener: () => void; // first thing in onOpenAutoFocus
  returnFocus: (event: Event) => void; // onCloseAutoFocus
};
```

Decisions:

- `returnFocus` calls `preventDefault()` and focuses the opener only when `document.activeElement` is `document.body` and the opener is still in the page. If a new page or another window already has the focus, it stays there.
- `DialogContent` runs `rememberOpener()` before the caller's own `onOpenAutoFocus`.
- Full form: on mount, `form.setFocus('cantidad', { shouldSelect: true })` unless `isTouchScreen()`.
- Cash count: it loads first, so it focuses `safebox-counted` when the field appears.

- [ ] **Step 1: Write the failing tests**

```tsx
// first-field.test.tsx: a DialogContent with <button>Uno</button><input data-first-field defaultValue="12" />
it('starts in the marked field, with its text selected', …
  expect(input).toHaveFocus();
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 2]);
it('keeps the cursor on the window itself on a phone', …   // matchMedia answers { matches: true }
  expect(screen.getByRole('dialog')).toHaveFocus();

// dialog.test.tsx: a plain button opens the window through state, no DialogTrigger
it('gives the focus back to the button that opened it', …
  await waitFor(() => expect(opener).toHaveFocus());
it('leaves the focus where it is when something else took it', …
  // closing also focuses another field
  expect(other).toHaveFocus();
```

And in `finance-form-fields.test.tsx`: a new entry starts with the cursor in Cantidad.

- [ ] **Step 2: Run them.** `pnpm test __tests__/components/shortcuts __tests__/components/ui __tests__/components/finance-form-fields.test.tsx`. Expected: the new ones fail, except "leaves the focus where it is".
- [ ] **Step 3: Return the focus.** Commit: `fix(ui): give the focus back when a window closes`
- [ ] **Step 4: The first field.** All pass, and so do `__tests__/crypto`, `__tests__/components/recurring` and the quick-add tests. Commit: `feat(ui): start in the first field on a computer`

---

### Task 6: N opens Nuevo registro, and the list shows the new record

**Files:**

- Create: `hooks/use-entries-changed.ts`
- Modify: `components/shortcuts/targets.ts`, `components/shortcuts/keyboard-shortcuts.tsx`, `components/quick-add/quick-add-sheet.tsx:333`, `components/finance-table.tsx:184`
- Test: `keyboard-shortcuts.test.tsx`, `finance-table.test.tsx`

**Interfaces:**

- Consumes: `useQuickAdd().open` from `@/components/quick-add/quick-add-context`.
- Produces:

```ts
// targets.ts
/** True when letters belong to where the focus is. */
export function isTyping(target: EventTarget | null): boolean;

// hooks/use-entries-changed.ts, the pattern of useCryptoChanged
export function notifyEntriesChanged(): void;
export function useEntriesChanged(reload: () => void): void;
```

Decisions:

- `isTyping` is true inside `form`, `input` (not a tick box), `textarea`, `select`, `[contenteditable="true"]`, `[role="combobox"]`, `[role="listbox"]`, `[role="option"]`, `[data-radix-popper-content-wrapper]` or `[data-shortcuts="off"]`.
- Every key without Cmd or Ctrl passes the same gate first. It stops on `defaultPrevented`, `isComposing`, `altKey`, `metaKey`, `ctrlKey` and `isTyping`, and on `repeat` except for the arrows. Later tasks add their keys behind this gate.
- `N` does nothing while a window is open.
- Quick add calls `notifyEntriesChanged()` next to `router.refresh()`. `FinanceTable` loads its rows again; a row waiting to be deleted stays hidden, as with any reload.

- [ ] **Step 1: Write the failing tests**

```tsx
it.each(['n', 'N'])('opens Nuevo registro with %s', …) // N is Caps Lock
  expect(open).toHaveBeenCalledTimes(1);
it.each([
  ['a text field', <input />],
  ['a native list', <select />],
  ['a button inside a form', <form><button type="button">Gasto</button></form>],
  ['a closed list', <button role="combobox" />],
  ['the Asistente', <div data-shortcuts="off"><button /></div>],
])('leaves the letter to %s', …)
  expect(open).not.toHaveBeenCalled();
it.each([['a tick box', <input type="checkbox" />], ['a button on the page', <button />]])('takes the letter on %s', …)
it('leaves Cmd+N to the browser and does nothing with a window open', …)

// finance-table.test.tsx
it('shows a record added in the quick-add window at once', async () => {
  // render, wait for Trabajo; getFinanceEntries now answers with one more row, 'Café'
  act(() => notifyEntriesChanged());
  expect(await screen.findByText('Café')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run them.** `pnpm test __tests__/components/shortcuts __tests__/components/finance-table.test.tsx`. Expected: the tests where something opens or appears fail; the ones where nothing happens pass already.
- [ ] **Step 3: The list.** Commit: `fix(records): show a record added in the window without a reload`
- [ ] **Step 4: The gate and `N`.** All pass. Commit: `feat(shell): open Nuevo registro with N`

---

### Task 7: The hint, the browser test, the first pull request

**Files:**

- Create: `components/shortcuts/save-hint.tsx`, `e2e/keyboard.spec.ts`
- Modify: the save buttons of Task 1 (not Comparar, not Usar IA; in quick add only when nothing is missing), `README.md` ("What it does today")
- Test: `__tests__/components/shortcuts/save-hint.test.tsx`

**Interfaces:**

- Produces: `export function SaveHint(): React.JSX.Element;` an `aria-hidden` `<kbd>` with `pointer-coarse:hidden`, text `⌘↵` on a Mac and `Ctrl ↵` elsewhere. Read the platform with `useSyncExternalStore`, so the server and the first render agree.

- [ ] **Step 1: Write the failing tests.** `⌘↵` when `navigator.platform` is `MacIntel`; `Ctrl ↵` when it is `Win32`; `getByRole('button', { name: 'Guardar' })` still finds the button with the hint inside.
- [ ] **Step 2: Run, implement, run.** `pnpm test __tests__/components/shortcuts`. Commit: `feat(ui): show Cmd+Enter on the save buttons`
- [ ] **Step 3: Write the browser test**

```ts
test('adds a record without the mouse', async ({ page }) => {
  await page.goto('/records');
  const sheet = page.getByRole('dialog', { name: 'Nuevo registro' });
  await expect(async () => {
    await page.keyboard.press('n'); // retried until the page listens
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type('12,5');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Que Teclado E2E');
  await page.keyboard.press('Tab'); // Añadir nota
  await page.keyboard.press('Tab'); // Categoría
  await page.keyboard.press('ArrowLeft'); // wraps round to Otra
  await page.keyboard.press('Enter');
  await page.keyboard.type('Tipo Teclado E2E');
  await page.keyboard.press('Enter'); // the cursor is now on the new category
  await page.keyboard.press('Tab'); // Pago
  // the same there with 'Plataforma E2E'
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(sheet).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Que Teclado E2E' }).first(),
  ).toBeVisible();
});
test('corrects a category and saves with the keyboard', async ({ page }) => {
  // open the first record's edit page, focus Categoría, type 'Tipo E2E', Enter
  await page.keyboard.press('ControlOrMeta+Enter');
  await page.waitForURL('/records');
});
```

- [ ] **Step 4: README.** One bullet: keys for record entry (`⌘↵`, `N`), pointing to the design. Commit: `test(quick-add): add a record in the browser without the mouse`
- [ ] **Step 5: Everything.** `pnpm check`, `pnpm test`, `pnpm knip`, `pnpm test:e2e`. Expected: all pass in the three browsers.
- [ ] **Step 6: Draft pull request** from the template, title `feat(entries): add and save records from the keyboard`. In "Financial & Data Integrity Impacts", say that a second press can no longer store a record twice.

---

# Part 2: moving around and acting

### Task 8: G and a letter, A for the Asistente

**Files:**

- Create: `config/shortcuts.ts`
- Modify: `components/shortcuts/keyboard-shortcuts.tsx`, `app/layout.tsx:56` (`tabIndex={-1}` and `outline-none` on `<main>`), `components/ai/ChatWidget.tsx`
- Test: `keyboard-shortcuts.test.tsx`, `__tests__/config/shortcuts.test.ts`, `chat-widget.test.tsx`

**Interfaces:**

- Consumes: the gate of Task 6; `openChat()` from `@/components/ai/chat-events`.
- Produces:

```ts
export const GO_KEYS: { key: string; name: string; href: string }[] = [
  { key: 'i', name: 'Inicio', href: '/dashboard' },
  { key: 'r', name: 'Registros', href: '/records' },
  { key: 'a', name: 'Análisis', href: '/analytics' },
  { key: 'e', name: 'Recurrentes', href: '/recurring' },
  { key: 'f', name: 'Caja fuerte', href: '/safebox' },
  { key: 'c', name: 'Cripto', href: '/investment/crypto' },
  { key: 't', name: 'Capturas', href: '/records/captures' },
  { key: 'p', name: 'Perfil', href: '/user' },
];
export const GO_WAIT_MS = 1500;
```

Decisions:

- The key after `G` belongs to `G`, also when it is unknown: `G` then `E` goes to Recurrentes and never edits a row. After `GO_WAIT_MS` the wait is over.
- Going to a page also calls `focus({ preventScroll: true })` on `<main>`, so the next Tab enters the page.
- Asistente: `data-shortcuts="off"` on the panel. `Esc` inside it closes it, unless the key was already used, and the focus returns to where it was before. Its field takes the focus at once; today it waits 100 ms, and fast typing after `A` would act on the page. The field is no longer `disabled` while it answers; `handleSubmit` already ignores Enter then. A disabled field would drop the focus on the page, and the next letters would act there.

- [ ] **Step 1: Write the failing tests**

```tsx
it('goes to Registros with G and R, and puts the focus on the page', …)
  expect(push).toHaveBeenCalledWith('/records');
  expect(document.querySelector('main')).toHaveFocus();
it('forgets G after a while', …)          // advance GO_WAIT_MS, then 'r'
  expect(push).not.toHaveBeenCalled();
it('gives the key after G to G only', …)  // 'g', 'n'
  expect(open).not.toHaveBeenCalled();
it('stays on the page for "ga" typed on a button inside a form', …)
  expect(push).not.toHaveBeenCalled();
it('opens the Asistente with A', …)

// shortcuts.test.ts
it('has a letter for every section of the side menu, and none twice', () => {
  expect(GO_KEYS.map((k) => k.href)).toEqual(expect.arrayContaining(NAV_ITEMS.map((i) => i.href)));
  expect(new Set(GO_KEYS.map((k) => k.key)).size).toBe(GO_KEYS.length);
});

// chat-widget.test.tsx
it('closes with Esc and gives the focus back', …)
it('has the cursor in its field as soon as it opens', …)   // no timer runs
it('keeps its field usable while it answers', …)   // status 'streaming'
```

- [ ] **Step 2: Run, implement, run.** `pnpm test __tests__/components/shortcuts __tests__/config __tests__/components/chat-widget.test.tsx`
- [ ] **Step 3: Commit.** `feat(shell): go to any page with G and a letter`, then `feat(ai): open the assistant with A and close it with Esc`

---

### Task 9: ↓ and ↑ move through the rows

**Files:**

- Create: `components/shortcuts/rows.ts`
- Modify: `components/shortcuts/keyboard-shortcuts.tsx`
- Modify (add `data-shortcut-row`): `components/finance-table.tsx:750` (`DesktopRow`), `components/crypto/crypto-transaction-table.tsx:498` (table rows only, not the phone list), `components/recurring/records-list.tsx` (`<li>`), `components/captures/capture-list.tsx` (`<li>`)
- Test: `__tests__/components/shortcuts/rows.test.tsx`, `recurring/recurring-records-search.test.tsx`

**Interfaces:**

- Consumes: `reachedWithKeys()` (Task 4).
- Produces:

```ts
/** The row with the focus, if it was reached with the keys and is not being saved. */
export function focusedRow(): HTMLElement | null;
/** Called on every key press: notes the place of the focused row for this address. */
export function rememberPlace(): void;
/** Moves the focus to a row. False when it did not move. */
export function moveRow(step: 1 | -1, fromTop?: boolean): boolean;
```

Decisions:

- Rows are `[data-shortcut-row]` without `aria-busy="true"`. The focus goes to the first `button:not(:disabled):not([role="checkbox"]), a[href]` of the row.
- No focused row: `↓` goes to the remembered place, limited to the last row, or to the first row if there is no place. `↑` goes to the row above the place, or does nothing.
- The place is `{ href: location.href, index }` in a module variable. Another address has no place, so a new page or search starts at the first row.
- The listener takes the key only when `moveRow` returns true. At the end of the list the page scrolls as usual.
- The marked row: `has-[:focus-visible]` on the row and `group-has-[:focus-visible]` on `PINNED_CELL`, with the colour of a selected row. `scroll-pt-11` on the box `records-scroll`, so the sticky header never covers the row.
- Recurrentes: `onFocus={showSelection ? onSelect : undefined}` on the row's button, so the side panel follows the arrows.

- [ ] **Step 1: Write the failing tests**

```tsx
// three rows: each a tick box, a button (A, B, C) and an Eliminar button
it('starts at the first row and moves one by one', …)     // ↓ ↓ ↑
  expect(buttonA).toHaveFocus();
it('goes to the row that took the place of a deleted one', …) // focus B, remove B, ↓
  expect(buttonC).toHaveFocus();
it('starts at the top on another address', …)             // history.pushState('/records?page=2')
it('skips a row that is being saved', …)                  // aria-busy="true"
it('says no at the end of the list', …)
  expect(moveRow(1)).toBe(false);
it('ignores a row that was clicked', …)                   // pointerDown + focus
  expect(focusedRow()).toBeNull();

// recurring-records-search.test.tsx, wide screen
it('shows the record of the focused row in the panel', …) // focus "Ver Gimnasio"
```

- [ ] **Step 2: Run, implement, run.** `pnpm test __tests__/components/shortcuts __tests__/components/recurring __tests__/components/finance-table.test.tsx __tests__/components/capture-list.test.tsx __tests__/crypto`
- [ ] **Step 3: Look at Registros in the local app** with the window narrow enough to hide columns. Expected: going up, the marked row is never under the header; the pinned cells have the same colour as the rest of the row.
- [ ] **Step 4: Commit.** `feat(records): move through the rows with the arrow keys`

---

### Task 10: E, D, ⌫ and ⌘Z act on the marked row

**Files:**

- Modify: `components/shortcuts/rows.ts`, `components/shortcuts/keyboard-shortcuts.tsx`
- Modify (marks `edit`, `duplicate`, `delete`): the `RowAction`s in `components/finance-table.tsx:869-892`, the `SheetAction`s in `components/records/record-detail-sheet.tsx:214-235`, the row buttons in `components/crypto/crypto-transaction-table.tsx`, Editar and Eliminar in `components/recurring/record-detail-panel.tsx:129-145` and `components/captures/capture-list.tsx`
- Modify: `hooks/use-pending-delete.tsx:138` (mark `undo`), `components/recurring/use-recurring-records.ts:134`, `components/crypto/crypto-transaction-table.tsx` (`handleDelete`), `components/captures/capture-list.tsx` (Cancelar gets the focus when "¿Eliminar?" opens)
- Test: `rows.test.tsx`, `keyboard-shortcuts.test.tsx`, `capture-list.test.tsx`, `crypto-transaction-table.test.tsx`

**Interfaces:**

- Produces: `export function pressRowAction(name: 'edit' | 'duplicate' | 'delete'): boolean;`

Decisions:

- With a window open: the marked button in that window. Otherwise there must be a `focusedRow()`: its own marked button, else the marked button outside every row (the side panel in Recurrentes), else nothing.
- `Backspace` and `Delete` both mean `delete`.
- `E` in Registros and Capturas opens another page, and until it is there the old list still listens. So after `E`, take the focus off the row in `setTimeout(…, 0)` when no window has opened. The place is already remembered.
- `⌘Z` / `Ctrl+Z` without Shift: only outside a field, with no window open, and not on `repeat`.
- New questions, exactly: `¿Eliminar "${record.name}"? No se puede deshacer.` and `¿Eliminar la transacción de ${symbol} del ${date}? No se puede deshacer.`, with the date as the table shows it.

- [ ] **Step 1: Write the failing tests**

```tsx
it.each([['e', 'Editar'], ['d', 'Duplicar'], ['Backspace', 'Eliminar'], ['Delete', 'Eliminar']])('%s presses %s in the marked row', …)
it('does nothing without a marked row, also after a click on one', …)
it('does nothing the second time, when the row is gone', …) // ⌫ removes the row, ⌫ again
  expect(onDelete).toHaveBeenCalledTimes(1);
it('deletes nothing while the edit page is loading', …)    // 'e', run the timers, 'Backspace'
  expect(onDelete).not.toHaveBeenCalled();
it('presses the panel beside the list when the row has no button', …)
it('acts only in the open window', …)   // a marked row behind, a window without marks on top
  expect(onDelete).not.toHaveBeenCalled();
it('brings the record back with Cmd+Z, but not from a field', …)

// capture-list.test.tsx
it('puts the focus on Cancelar when it asks', …)
// crypto-transaction-table.test.tsx
expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('BTC'));
```

- [ ] **Step 2: Run, implement, run.** Same command as Task 9 plus `__tests__/components/records`.
- [ ] **Step 3: Commit.** `feat(records): edit, duplicate and delete the marked row from the keyboard`, then `feat(records): undo a delete with Cmd+Z`

---

### Task 11: B and / to search, ⇧← ⇧→ for pages

**Files:**

- Modify: `components/shortcuts/keyboard-shortcuts.tsx`, `components/search-filter.tsx:290-298` and `:404`, `components/recurring/records-controls.tsx:77`, `components/crypto/crypto-search-filter.tsx:134`
- Modify (marks `page-prev`, `page-next`): `components/finance-table.tsx:956-969`, `components/crypto/crypto-transaction-table.tsx:617-633` (on the link only, not on the disabled text)
- Test: `keyboard-shortcuts.test.tsx`, `search-filter-suggestions.test.tsx`

Decisions:

- `b` and `/` focus the marked field and select its text. `/` comes with Shift on the owner's keyboards, so Shift does not stop it.
- `↓` in the marked field, when the field did not use the key: `moveRow(1, true)`.
- In Registros, `↓` opens the closed tag suggestions again only when the text differs from the search already applied (`searchParams.get('search') ?? ''`). The test "opens again on ArrowDown after it was closed" stays as it is.
- Shift with `←` or `→`, outside a field: click `page-prev` or `page-next`.

- [ ] **Step 1: Write the failing tests**

```tsx
it.each([{ key: 'b' }, { key: 'B' }, { key: '/', shiftKey: true }])('goes to the search field', …)
  expect(search).toHaveFocus();
it('goes from the search field to the first row, not to the remembered one', …)
it('leaves ↓ to the field when the field used it', …)     // its handler calls preventDefault()
it('changes the page with Shift and an arrow, not with the arrow alone', …)

// search-filter-suggestions.test.tsx, address with ?search=ga
it('leaves ↓ alone when that search is already applied', () => {
  expect(fireEvent.keyDown(box(), { key: 'ArrowDown' })).toBe(true);
  expect(list()).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run, implement, run.** `pnpm test __tests__/components/shortcuts __tests__/components/search-filter-suggestions.test.tsx __tests__/components/search-filter.test.tsx`
- [ ] **Step 3: Commit.** `feat(records): search with B and change the page from the keyboard`

---

### Task 12: The window with all the keys, and the second pull request

**Files:**

- Create: `components/shortcuts/shortcuts-window.tsx`, `components/shortcuts/shortcut-events.ts`
- Modify: `app/layout.tsx`, `components/shortcuts/keyboard-shortcuts.tsx`, `components/sidebar.tsx` (entry "Atajos" under "Asistente", icon `Keyboard`), `README.md`, `e2e/keyboard.spec.ts`
- Test: `__tests__/components/shortcuts/shortcuts-window.test.tsx`

**Interfaces:**

- Consumes: `GO_KEYS`, `DialogContent`.
- Produces: `export function openShortcuts(): void;` and `export function ShortcutsWindow(): React.JSX.Element;`

The window has the title "Atajos de teclado" and three groups:

| Group     | Lines                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General   | `N` Nuevo registro · `⌘↵` Guardar · `A` Asistente · `⌘Z` Deshacer un borrado · `?` Ver los atajos · `Esc` Cerrar                                        |
| Ir a      | `G` and then each of `GO_KEYS`                                                                                                                          |
| En listas | `B` or `/` Buscar · `↓ ↑` Moverse · `↵` Abrir (en Capturas, confirmar) · `E` Editar · `D` Duplicar · `⌫` Eliminar · `⇧← ⇧→` Página anterior y siguiente |

Outside a Mac, `⌘` is shown as `Ctrl`.

- [ ] **Step 1: Write the failing tests.** `?` (with Shift) opens the window; every name in `GO_KEYS` is in it; `?` in a field writes a question mark and opens nothing.
- [ ] **Step 2: Run, implement, run.** `pnpm test __tests__/components/shortcuts`. Commit: `feat(shell): show all the keys with ?`
- [ ] **Step 3: Browser tests**

```ts
test('finds a record and opens it with the keyboard', async ({ page }) => {
  // from /dashboard: G R, wait for /records; B, type 'Que Teclado E2E', Enter
  // wait until the first row is that record, then ArrowDown, Enter
  await expect(
    page.getByRole('dialog', { name: 'Que Teclado E2E' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'Que Teclado E2E' }).first(),
  ).toBeFocused();
});
test('deletes a row and brings it back', async ({ page }) => {
  // ArrowDown, Backspace: the toast "Registro eliminado"; then ControlOrMeta+z
  await expect(page.locator('tbody tr')).toHaveCount(before);
});
```

- [ ] **Step 4: README.** Complete the bullet with the keys of Part 2. Commit: `test(shell): move, open, delete and undo in the browser with the keyboard`
- [ ] **Step 5: Everything.** `pnpm check`, `pnpm test`, `pnpm knip`, `pnpm test:e2e`. Expected: all pass in the three browsers.
- [ ] **Step 6: Draft pull request** from the template, title `feat(shell): move around the app from the keyboard`, based on Part 1's branch until that one is merged.
