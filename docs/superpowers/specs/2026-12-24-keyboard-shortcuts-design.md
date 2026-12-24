# Keyboard shortcuts

## Why

The owner adds and corrects records on a computer and does not like to reach
for the mouse. The first goal is the easiest possible record entry. The second
is the basics: move around the app and act on a record with the keyboard.

Today the keyboard works only in part. Seen in the browser on 2026-12-24, with
sample data:

| What a person does                                               | What happens today                                                         |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Opens a record, corrects the category, wants to save             | 15 presses of Tab to reach "Actualizar"                                    |
| Opens the category list of a "Vivienda" record and presses Enter | The category becomes "Salario", the first one in the list                  |
| Opens the quick-add window                                       | The cursor stays on the page behind; about 27 presses of Tab to get to Qué |
| Writes in that window and closes it with Esc                     | The cursor is nowhere; Tab starts again at the top of the page             |
| Adds a record in that window while looking at Registros          | The list does not show it until the page is reloaded                       |
| Presses "Guardar" again while the next page is still loading     | The record is stored twice                                                 |

The double record was tested with a next page that takes three seconds to load.
One more problem is clear from the code: in the quick-add window, Enter on a
category reached with Tab saves the record instead of choosing that category.

## Goals

- Add, correct and save a record without the mouse.
- Reach every page, and open, edit, duplicate or delete a row, with a few keys.
- A key never surprises: not while typing, not behind an open window, not twice.
- The mouse and the phone work as before.

## Non-goals

- No command menu, no custom keys, no switch to turn the keys off.
- No keys for the charts and filters in Análisis.
- No J/K, no key to tick several rows, no "save and add another".
- No list keys in the Caja fuerte history: its rows only have a delete button.
- Cripto, Caja fuerte and Recurrentes keep the browser question before a delete.
- No new dependency, no database change, no API change.

## Approaches

- **A. One key listener that presses the buttons already on screen (picked).**
  A button gets a small mark in the code, for example "this one saves". The
  listener finds the mark and presses the button. A disabled button, a check, a
  delete question and the undo message keep working with no extra code.
- B. A hotkeys library. A new dependency for the easy part. The hard parts stay
  ours: which window is on top, open lists, and where the cursor goes after a
  delete.
- C. A key handler in each form and page. The same rules in about ten files,
  and they drift apart.

## Design

### 1. The keys

| Key                         | What it does                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `⌘↵` or `Ctrl+↵`            | Saves the form you are in                                                                                           |
| `N`                         | Opens Nuevo registro                                                                                                |
| `A`                         | Opens the Asistente                                                                                                 |
| `G`, then `I R A E F C T P` | Goes to Inicio, Registros, Análisis, rEcurrentes, caja Fuerte, Cripto, capTuras, Perfil                             |
| `B` or `/`                  | Goes to the search field (Registros, Recurrentes, Cripto)                                                           |
| `↓` `↑`                     | Moves through the rows (Registros, Recurrentes, Cripto, Capturas); from the search field, `↓` goes to the first row |
| `↵`                         | Presses the first button of the row: opens the record; Confirmar in Capturas; Editar in Cripto                      |
| `E`, `D`, `⌫` or `Supr`     | Edits, duplicates or deletes the marked row, or the record in the open window                                       |
| `⌘Z` or `Ctrl+Z`            | Presses Deshacer while that message is on screen                                                                    |
| `⇧←` `⇧→`                   | Previous and next page (Registros, Cripto)                                                                          |
| `?`                         | Shows all the keys                                                                                                  |
| `Esc`                       | Closes the open window, and now also the Asistente                                                                  |

`B` (Buscar) exists because `/` is Shift+7 on Spanish and German keyboards.
Pages need Shift because the plain arrows scroll the wide table sideways.

### 2. The rules for every key

1. A key presses a real button. If there is no such button on screen, or it is
   disabled, nothing happens.
2. With a window open, only that window counts. The lists that drop down from a
   field and the Asistente are not windows.
3. Letters, arrows and `⌫` do nothing while the cursor is in a field, a form, an
   open list or the Asistente. Example: "ga" typed on the Gasto button of a
   half-corrected record must not open Análisis. One exception: `↓` in the
   search field goes to the first row.
4. `E`, `D` and `⌫` act only on a row reached with the keys, never on one that
   was clicked. The marked row is visible.
5. A key held down counts once, except the arrows.
6. The keys are off when nobody is signed in.
7. A page, a list or a window that is about to change takes no keys until the new
   one is there. Example: after a search, a quick `⌫` must not delete a record of
   the old list.

### 3. Saving with ⌘↵

It works in the full form (new and edit), the quick-add window, Recurrentes,
Cripto and both Caja fuerte forms. In the cash count it first presses Comparar,
then Guardar ajuste. In "Escribir con IA" it presses Usar IA.

- What you were doing is finished first: the option you moved to is taken, a
  typed tag is added, a new category name is used. Then the form saves.
- A list you opened but did not touch picks nothing. It closes and the form saves.
- If a field is missing, the cursor goes to that field.
- In the full form the button stays off after a save until the next page is on
  screen. This also fixes the double record for the mouse.

### 4. Lists (Qué, Categoría, Plataforma…)

- A list opens on the saved option, so Enter right after opening changes nothing.
- A letter typed on a closed list opens it with that letter as the search. `↓`
  opens it too.

### 5. Fewer Tab stops

- Gasto / Ingreso / Inversión is one stop. The arrows change the choice.
- Each row of categories or payments in the quick-add window is one stop. The
  arrows move, Enter or Space chooses. The chosen one jumps to the front of the
  row, as today, and the cursor stays on it.
- Tab skips the number keys and "Borrar qué". Digits still work from the keyboard.
- In the full form, Tab follows what the eye sees on a computer: Plataforma,
  Quién, Fecha, Hora. Today it goes to Fecha and Hora first and then back.

### 6. Quick-add window

- Enter presses the button you reached with Tab or the arrows. In a text field,
  or after a mouse click on a category, Enter still saves, as today.
- `↓` and `↑` move through the suggestions under Qué, Enter takes one, Esc closes
  them without closing the window.

### 7. Where the cursor starts and returns

- On a computer, the cursor starts on the amount in the full form and in the
  quick-add window, and on the first field in the other windows. On a phone it
  does not, because the on-screen keyboard would cover half of the window. A
  computer without a mouse counts as a computer.
- When a window closes, the cursor goes back to what opened it. If something
  else already has the cursor, it stays there.
- After `G`, the next Tab goes into the page, not through the side menu.

### 8. Registros shows a new record at once

After a save in the quick-add window, the Registros list loads its rows again.
With `N`, adding a record while looking at the list becomes the normal case.

### 9. Rows

- The list remembers your place. When the marked row goes away (deleted,
  confirmed), no row is marked, so a second `⌫` by accident does nothing. The next
  `↓` goes to the row that took its place.
- The place also survives an edit: save, land on the list, press `↓`, and you are
  back on that row. This needs the same address, so a search or a page is lost,
  as today.
- A capture that is still being saved is skipped, so `↵ ↓ ↵ ↓` confirms one
  capture after another.
- In Recurrentes on a wide screen, the panel at the side follows the arrows, and
  `E` and `⌫` press its buttons. On a narrow screen, open the record first.
- `⌫` in Recurrentes and Cripto leads to the browser question. That question now
  names the record, because there is no undo there.

### 10. How the keys are found

- A small "⌘↵" ("Ctrl ↵" outside a Mac) on the save buttons, on computers only.
- A window "Atajos de teclado" with all the keys: press `?`, or use the new
  entry "Atajos" in the side menu.

## Who decided what

- **Chosen by the owner from the first assessment:** `⌘↵` in every form, Enter
  and the lists behaving as expected, the start of the cursor, `N`, the arrows
  under Qué, fewer Tab stops, a letter that opens a list, and the hint on the
  save buttons.
- **Asked for by the owner:** basic keys to move around and to act on records.
  Which keys, and the rules for rows, are my calls.
- **Added after the browser checks, my calls:** the double record, the list that
  does not show a new record, the cursor that returns when a window closes, the
  cursor that goes to a missing field, the place of Quién in the Tab order, and
  the name in the delete question.

## Traps for the builder

- Safari skips plain buttons and links with Tab. Every stop needs `tabIndex={0}`
  written out.
- In Chrome, one key press after a mouse click makes a button look "reached with
  the keyboard" (`:focus-visible`). Do not use it for the rules in 2.4 and 6;
  follow clicks and keys ourselves.
- Firefox sends a form by itself on `⌘↵`. Without `preventDefault` the record is
  saved twice.
- The list that drops down (Radix Popover) also has `role="dialog"`. It must not
  count as a window.
- Our windows open without a Radix trigger, so Radix does not give the focus back.
- React handles a key before a listener on `window` does. A `stopPropagation` in
  a field hides the key from the listener; "Otra" does that today.
- Cripto has its phone rows and its table rows in the page at the same time.
- After a key that opens another page, the old page still listens until the new
  one is there. `E` and a quick `⌫` must not delete the record. A search has two
  such gaps: first the address changes, then the rows.
- Playwright finds buttons by name. A hint inside a button must be `aria-hidden`.

## Left to the builder

- The exact look of the marked row, with the colours the table already uses.
- The layout of the "Atajos de teclado" window.
