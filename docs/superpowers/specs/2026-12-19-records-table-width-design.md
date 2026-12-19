# Records table: full width, every column, reachable actions

Date: 2026-12-19. Branch: `feat/records-table-width`. Size: small change.

## Why

On desktop, the owner wants to see every field of every record in one view,
mainly while adding, editing or duplicating entries. Today that is not possible:

- Every page sits in a box of at most 1152 px (`app/layout.tsx`, `max-w-6xl`).
  A bigger monitor only adds empty space at the sides.
- The table hides "Quién" below 1280 px and "Nota" and "Comercio" below 1536 px.
- From 1536 px up, the table needs ~1252 px but its box is 1088 px, so
  "Cantidad" and the edit, duplicate and delete buttons fall off the right
  edge. You must scroll sideways to act on a record. Measured on production at
  1280, 1536 and 1920 px.
- Tags never show in the table. "Dato" (42 km) and "Pago 3" hide inside "Nota".

## Goals

- The edit, duplicate and delete actions are always reachable without
  scrolling sideways. They need not be visible all the time.
- Every column shows on desktop, with no column hidden by window width.
- Tags and Dato have their own columns.

## Non-goals

- Mobile (below 768 px) does not change: it keeps the grouped list.
- Columns resized by dragging, and a menu to show or hide columns. We can add
  them later if they are still missed.
- Other pages keep the 1152 px box.

## Anti-goals

- An empty column that only holds buttons on hover.
- Any action that ends up outside the visible table.

## Approaches considered

For the page width, one sensible way: lift the width limit on `/records` only.

For the actions:

1. **Floating glass bar on hover (picked).** It takes no column. It appears
   over the right end of the hovered or focused row, and it is pinned to the
   visible right edge. It is as fast as today: one click for each action.
2. A narrow "⋯" button pinned on the right, which opens a menu. It is always
   visible, but every action needs one extra click, and it takes ~40 px.
3. A right-click menu. It takes no space, but nobody finds it without being
   told.

The owner picked 1, and asked for the iPhone-style glass look.

## Design

1. **Width.** On desktop, `/records` fills all the room next to the sidebar.
   Other pages keep `max-w-6xl`.
2. **Columns, in order:** checkbox, Qué, Tipo, Acción, Plataforma pago, Quién,
   Nota, Comercio, Etiquetas, Dato, Fecha, Cantidad. The "Acciones" column is
   removed. No column is hidden by window width any more.
   - **Etiquetas:** `TagChip`s, as in the record detail sheet. A click filters
     the list by that tag and does not open the row. It shows at most 2 chips,
     then "+N".
   - **Dato:** `formatDato` (for example "42 km"), and "Pago 3" when the entry
     belongs to a counted recurring record. It is empty otherwise. "Nota" then
     shows only `detalle1`.
3. **Pinned edges.** The checkbox and "Qué" stay pinned on the left, and
   "Cantidad" on the right. On narrow screens, only the middle columns scroll
   sideways.
4. **Action bar.** On row hover, or on keyboard focus inside the row, the bar
   shows the edit, duplicate and delete buttons just left of "Cantidad", so
   the amount stays readable and a click on it still opens the detail sheet.
   It moves with the pinned "Cantidad" column, so it is always in view. A
   mouse click on the row checkbox does not keep it open. It uses the existing `.glass` utility (translucent + blur), with a
   hairline border and a rounded pill shape. Touch devices with no hover open
   the row's detail sheet, which already has the three actions.
5. **Widths.** Free-text columns (Qué, Nota, Comercio) get more room and still
   truncate with "…" and a `title` tooltip, so the full text shows on hover.
   The table fits with no scrolling from about 1700 px wide.
6. **Scrolling.** The table scrolls inside its own box, sized to the window,
   so the sideways scrollbar is always on screen and the header row stays at
   the top. A soft fade on a pinned column shows that columns are hidden on
   that side.
7. **Tags in the row.** On desktop the Etiquetas column replaces the small
   tags under the title, so no tag shows twice. The mobile list keeps them.

## Left to the builder

- Exact column widths and the truncation limits.
- How the pinned columns paint their background and divider while the middle
  columns scroll, and how the bar fades in.
- Test updates: `__tests__` for the finance table, and e2e specs that click
  "Editar", "Duplicar" or "Eliminar" by their accessible names, which must keep
  working.
