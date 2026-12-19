# Undo for record deletes

## Why

The owner clicked a record's trash icon by mistake. A toast said "Registro
eliminado", but it did not say which record and offered no way back. The
record was lost for good, because the delete removes the row from the database
at once. The owner saw the mistake right away, so an undo in that toast would
have been enough.

This is a personal app: we want the simple fix, not the most robust one.

## Goals

- Every record delete can be undone for a few seconds.
- The toast names the record that was deleted.
- Deleting many records at once asks first.

## Non-goals

- No trash view, no restore after the toast is gone.
- No database change (no "deleted" mark on `finance_entries`).
- Crypto, caja fuerte and recurring keep their browser `confirm()` for now.
- Captures keep their own confirm step.

## Approaches

- **A. Wait before deleting (picked).** The row leaves the screen at once; the
  server delete runs only when the toast closes. Deshacer puts the row back and
  the database never changes. No migration. If the tab closes during the wait,
  the record is not deleted; it comes back on the next visit. That is the safe
  way to fail.
- B. Mark as deleted in the database. Allows a trash view, but needs a
  production migration, and every total, chart and list must skip marked
  rows. One missed query gives wrong balances silently. Too much for a
  personal app.
- C. Confirmation dialog only. Smallest change, but people click through it on
  autopilot, and a confirmed delete is still permanent.

## Design

1. **Pending delete.** Deleting a record (trash icon in a table row, or
   Eliminar in the detail sheet) removes it from the list and shows a toast:
   title "Registro eliminado", description naming the record (concept, amount,
   date, for example "Mercadona · 42,30 € · 12 dic"), and a **Deshacer** action.
2. **Commit.** When the toast closes (timeout or dismiss), the app calls
   `deleteEntry`. If that fails, the row comes back and an error toast shows.
3. **Undo.** Deshacer cancels the pending delete and puts the row back where it
   was. No server call.
4. **Bulk delete.** "Eliminar seleccionadas" opens a dialog first: "¿Eliminar N
   registros?", with Cancelar focused. After confirming, the same pending
   delete and undo apply to the whole group ("12 registros eliminados ·
   Deshacer").
5. **Undo window.** One constant, 8 seconds, easy to change.
6. **Row icon stays.** With undo, a wrong click costs one tap to fix.

## Traps for the builder

- `hooks/use-toast.ts` has `TOAST_LIMIT = 1`: a second delete replaces the
  first toast. The first pending delete must then commit at once, not be lost
  and not be left hanging.
- Leaving the page during the wait: the delete must still happen. Sending
  it at the moment of the page change does not work (see "Changed after
  testing"). On tab close it is fine to drop it (the record survives).
- The table also refreshes from the server (pagination, filters). A refresh
  during the wait must not bring the pending row back on screen.

## Left to the builder

- Where the pending-delete logic lives (a small hook shared by the table and
  the detail sheet is the obvious shape).
- Exact description format for the toast, using the existing formatters.

## Changed after testing in the browser (2026-12-19)

- Leaving the records page during the wait left the toast open for ever and
  never deleted the record. A server action only works on a page that
  imports it, so the dashboard rejected `deleteEntry`.
- Fix: the waiting batch lives outside React (like the toast store). Its
  timer and its Deshacer toast survive a page change; Deshacer works on any
  page; coming back to the records page keeps the row hidden. The delete goes
  through a new `DELETE /api/entries` route (body `{ ids }`, scoped to the
  signed-in user). Still no database change.
- The toast description uses the list's sign rules and short date
  ("Gasto aleatorio · -134,85 € · 27 nov 2026").
