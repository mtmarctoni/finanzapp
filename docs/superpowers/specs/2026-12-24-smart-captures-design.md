# Smart captures: file the screenshot the way the owner would

Part 4 of 4 of the entry fields work
([2026-12-08-entry-fields-design.md](2026-12-08-entry-fields-design.md)).
How captures work today is in [screenshot-capture.md](../../screenshot-capture.md).

## Why

The owner pays, takes a screenshot of the payment in the bank app, and shares
it with an iPhone Shortcut. FinanzApp should then hold the entry as the owner
would have typed it, and the owner only confirms it.

Two things were wrong in December 2026:

1. Nothing was saved. The two free AI models that read the pictures were
   overloaded. Step 1 fixes that.
2. A capture that does get saved is not filed the owner's way. For a
   supermarket payment:

   |            | Saved today     | How the owner files it |
   | ---------- | --------------- | ---------------------- |
   | Comercio   | (empty)         | Mercadona              |
   | Qué        | Mercadona       | Supermercado           |
   | Categoría  | Supermercado    | Comida                 |
   | Plataforma | Tarjeta         | the card that was used |
   | State      | already checked | waits for the owner    |

## Goals

- Shop, Qué, Categoría, card, amount, date and time are right without typing.
- A shop the owner has used before is filed the way they filed it.
- A new shop gets a guess from the owner's own categories, not from a fixed
  list.
- Every capture waits for the owner's confirmation.
- It costs nothing.

## Non-goals

- Exchange rates. A foreign payment with no euro amount on screen still waits
  for the owner to add the euros.
- Several payments from one screenshot.
- Confirming captures automatically, or all at once.
- Old entries. No existing row changes.
- Typed entries and the chat. Four of the seven free text models in
  `lib/ai/fallback.ts` no longer exist, and one needs a key that production
  does not have. That is a separate fix.
- A Comercio field in the quick-add sheet. Entries added there have none, so
  they count for the list of pairs below but not as history of a shop.
- Replacing the "joyntlanda" word with a switch (part 3).

## Anti-goals

- A wrong amount that looks right. In doubt the capture says what to check.
- A picture or an account number sent to a service that keeps it.
- A paid fallback.

## Constraints

- **Groq's free plan.** The image model takes a little under 2 pictures a
  minute (7,000 input tokens; one picture costs about 3,650) and about 50 a
  day (200,000 tokens). The text model has its own limits: 8,000 tokens a
  minute, and 100 requests and 200,000 tokens a day. All of them are for the
  whole Groq account.
- **The repository is public.** Real screenshots, card digits, account
  numbers and names never go into code, tests, docs, commits or pull requests.
- **Production data.** A schema change needs the owner's go-ahead at that
  moment, a backup, and an additive, re-runnable file in `db/migrations/`.

## Approaches

### Who reads the screenshot

1. **The text on the screen first, the picture as a backup. Recommended.** The
   iPhone reads the text itself (Shortcuts action "Extraer texto de la
   imagen") and sends it with the picture. Costs the owner one edit of the
   Shortcut.
2. The picture only. No edit, but the free image model misspells shops, and a
   misspelled shop is not recognised the next time.
3. OpenAI. Ruled out: using its API costs extra.

Measured on 24 December 2026 with 7 real screenshots from the owner, read
several times each. The text came from Apple's text recognition on a Mac,
which is the same kind the iPhone has:

|                         | Picture (`qwen/qwen3.8-27b`)     | Text (`openai/gpt-oss-120b`)    |
| ----------------------- | -------------------------------- | ------------------------------- |
| Amount                  | 23 of 23                         | 21 of 21                        |
| Shop as printed         | 26 of 32                         | 21 of 21                        |
| Year, when not printed  | wrong at times (fixed in step 1) | right                           |
| Card digits, when shown | 6 of 6                           | 6 of 6, after one prompt change |

`openai/gpt-oss-20b` took the phone's clock for the payment time and missed
card digits, so it is not used.

### How the app learns the owner's way

1. **From the ledger. Recommended.** Look at how the owner filed that shop the
   last times. The entries typed over the years count from the first day, and
   a correction counts at once. In an old export this gave the right Categoría
   and Qué together for 84% of the entries of a known shop, and about 3 of 4
   entries were at a known shop.
2. The shop memory in the `merchants` table. It knows no Qué, it starts nearly
   empty, and it learns wrong shops: when the owner corrects Qué to
   "Supermercado", it learns a shop called "Supermercado".
3. Rules written by hand. They need upkeep for ever.

### How the card is recognised

1. **By the last digits on the screen, learned from confirmed entries.
   Recommended.** 6 of the 7 screens show digits; only 1 shows the name of its
   app. Needs one new column.
2. Asking the AI which app the screen looks like. Tried on the 7 pictures: it
   named an app for 3, and 2 of those were wrong.
3. A list of cards typed in Perfil. One more screen to build and keep up to
   date.

## Design

### Reading

`POST /api/v1/captures` accepts one more, optional form field: `text`. A
Shortcut that does not send it keeps working as in step 1.

1. The exact same image was saved before: answer as today, no AI call.
2. With `text`: hide account numbers, then ask the text model. Every IBAN and
   every run of 12 or more digits is cut down to `*` and its last 4 digits.
3. Use that answer when it is one payment, it has a shop, and its amount is
   printed in the text (the app checks this itself).
4. Otherwise, or when the text model is busy, read the picture. The app does
   not wait for the text model; the picture model has its own limit.
5. Neither works: nothing is saved and the notification says so.

Both readers answer the same questions and share one prompt. The questions
that are new:

- **Short shop name**: "Mercadona" for "MERCADONA AVDA DIAGONAL 0412". No
  city, branch, legal form or payment prefix ("SumUp \*").
- **Categoría and Qué**: one line of the owner's own list, copied exactly.
- **Card digits**: the last 4 digits of the card or account, if shown.

The list is the owner's Categoría and Qué pairs of the last 24 months, most
used first, at most 60. Only those names go to Groq, with no amounts and no
Comercio. Captures and tickets saved before step 2 are left out, because they
hold the shop in Qué. An owner with no entries yet gets the fixed category
list, as today.

### Shop (Comercio)

The first that applies:

1. The same printed name is on an entry the owner has confirmed: the Comercio
   of the latest one. The `merchants` table already keeps one row per printed
   name and each capture links to it (`merchant_id`), so nothing new is
   stored, and a later correction of the entry counts too.
2. The printed or the short name is a Comercio in the ledger. Case, accents,
   legal forms and numbers do not count (`normalizeMerchantName`). The owner's
   spelling is used.
3. All the words of a Comercio in the ledger are in the printed name, **and**
   the AI picked the Categoría the owner uses there. "Carrefour" is found in
   "CARREFOUR EXPRESS". "Amazon" is not taken for "Amazon Prime", because one
   is shopping and the other is a subscription.
4. It is a new shop: the short name. The capture says "Comercio nuevo".

### Categoría and Qué

1. Known shop: the pair used most in its last 10 entries of the same kind
   (Gasto or Ingreso); on a tie, the latest. If fewer than half agree, the
   capture says "Comprueba la categoría".
2. New shop: the pair the AI picked, if it is on the list.
3. Neither: the owner's "Otros Gastos" category (in the owner's spelling), the
   shop as Qué, and "Comprueba la categoría".

Captures that still wait for confirmation never count as history. Neither do
Comercio values that are only a number or one of the app's own notes.

**The "Comercios aprendidos" list in Perfil goes away**, with the code that
fed it. The app now learns from the entries, so correcting an entry is how the
owner corrects the app. The table stays, for the links in 1 above.

### Card (Plataforma)

1. The digits were on an entry the owner confirmed: its Plataforma. The
   latest confirmation wins.
2. The app or bank is named on the screen: the owner's label, as today.
3. The Plataforma used most in the shop's last 10 entries, and "Comprueba la
   tarjeta".
4. `Tarjeta`, and "Comprueba la tarjeta".

So the owner picks each card once, and it is right from then on.

**Shared account.** On the "joyntlanda" platform only half is stored, as today.
What changes is that the app halves only when 1 or 2 found the card. A guess
(3) never picks the shared account: the full amount is stored, and the capture
asks "¿Cuenta compartida?".

The digits need a column: `finance_entries.tarjeta VARCHAR(4)`, empty for
every existing entry. It is not shown in the forms.

All of this section ships in step 4. Until then the card and the half are
decided as today, with the shop's last 10 entries in place of the shop memory.

### The other fields

- **Nota** stays empty for a bank screen. Today it gets the AI's description
  ("Online transaction"). A paper receipt keeps its description, and so does a
  screen whose description names "joyntlanda": it is stored as half, as today.
- **The app's own notes** ("Importe original: 23,80 USD", "mitad de 40,00 €")
  move from Comercio to Nota. The app keeps reading them from Comercio on
  older captures.
- **Quién** stays "Yo".

### Waiting for confirmation

Every new capture is stored as pending, also with nothing to check. In
`origen` that is `captura_revisar` with no codes, which the app already reads
as pending. Three codes are new: shop, category and card. Captures saved
before this change keep their state.

- **Registros > Capturas**: the shop as the title, then "Comida · Supermercado
  · Revolut", then only what needs a check. Confirmar, Editar and Eliminar
  stay.
- **Notification**: "Guardado: 43,20 € en Mercadona (Supermercado, Revolut).
  Confírmalo en Registros > Capturas."
- The endpoint keeps answering `saved` when there is nothing to check and
  `needs_review` when there is.

### Duplicates

A payment typed by hand as Qué "Supermercado", Comercio "Mercadona" is not
found today when its screenshot arrives, because only Qué is compared. From
step 2:

- The capture's printed name and shop are compared with the entry's Comercio
  and with its Qué.
- An entry without a Comercio also matches on the same Qué, for screenshots
  only. There it is just a warning; a ticket photo stops at "Ya tienes esta
  entrada", so it needs the shop's name to match.

### When it cannot work

If Groq has retired the model or refuses the key, waiting does not help. The
notification then says that the reader is broken, instead of "inténtalo en
unos minutos".

### Ticket photos inside the app

The photo button in the app uses the same reader and the same rules, so a
ticket and a screenshot of the same purchase get the same Comercio, Qué and
Categoría. The owner checks them in the form. It has no text to send, so it
always uses the picture. With no card found it still says "Efectivo".

The form must keep the category it is given: today `categoryParam` in
`app/new/page.tsx` turns "Comida" into "Restaurantes".

## Steps

Each is its own draft pull request, useful without the next one.

1. **It works again.** Groq reads the pictures; the right year on dates
   without one.
2. **It files the owner's way.** Shop, Categoría and Qué, always pending,
   duplicates, ticket photos. The help in Perfil says that each capture is
   confirmed in Registros > Capturas.
3. **It reads the text.** The `text` field, the new Shortcut step in Perfil
   and in the docs, the honest message when the reader is broken.
4. **It knows the card.** The digits and their column. Merging deploys, so the
   migration runs on production before the merge.

## Tests

- Unit tests for every rule above, with invented shops and digits.
- The database tests in `__tests__/integration` cover the ledger lookups,
  pending captures not counting as history, and duplicates typed by hand.
- `e2e/captures.spec.ts` follows the new list row.
- A script, `scripts/check-captures.ts <folder>`, runs the real readers on the
  pictures and texts of a folder outside the repository and compares shop,
  amount, date, time and digits with an `expected.json` there. The owner's
  corrected table of the 7 screenshots is that file. The script is run in
  steps 2 to 4, and again whenever a model is replaced.
- Invented texts for what the 7 do not show: a list of payments, a foreign
  payment, a refund, a Bizum received, a paper receipt.

Done when the script reads all 7 right, and the same 7 sent from the iPhone
are filed as in the owner's table: Comercio, amount and date at once,
Categoría and Qué when the shop is already in the ledger, and the card from
its second capture on.

## Left to the builder

- Prompt wording, as long as the script still reads everything right.
- The SQL and where the filing rules live.
- The time given to each reader, together under 55 seconds.
- Commit split, following `AGENTS.md`.
