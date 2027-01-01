# Screenshot capture

Right after paying, the owner takes a screenshot of the movement in whatever
bank app they used and shares it with an Apple Shortcut. The Shortcut posts the
image to `POST /api/v1/captures`, FinanzApp reads the shop, amount and date
with a free vision model, files the entry the way the owner files that shop,
and the Shortcut shows the reply as a notification. Every capture then waits in
Registros > Capturas until the owner confirms it.

Registros > Capturas also holds what a personal agent saved
([agent-api.md](agent-api.md)). Those entries share the state and the reasons
described here, but they wait only when there is something to check.

iOS does not let a web app appear in the share sheet, so the Shortcut is the
way in. It is built once by hand; the steps are below and on `/user` under
"Capturas desde el iPhone".

## Design

- **One reader for every image.** `lib/receipts/extract.ts` reads paper
  receipts and bank-app screens with one prompt
  (`buildReceiptParseSystemPrompt`) and one schema. The in-app receipt route
  (`/api/ai/parse-receipt`) and this endpoint both use it. The prompt describes
  what to look for (counterparty, amount and currency, euro charge, date,
  direction, bank) instead of naming bank layouts, so a bank it has never seen
  works the same way.
- **Today is Madrid's today, per request.** The prompt is built on every call
  with the Europe/Madrid date and the day before, so "Hoy, 14:32" and "Ayer"
  resolve correctly. The old receipt prompt computed the date once at module
  load and went stale on a long-lived server.
- **The saving rules are a pure function** (`lib/captures/decide.ts`); the
  database checks around it live in `lib/captures/process.ts`.
- **The owner's own entries are the only memory.** `lib/filing/` looks up how
  the owner filed the shop before; nothing is learned or stored apart. So the
  owner corrects the app by correcting an entry. See "Shop, category and
  platform".
- **Every capture waits for the owner.** The state is a value of `origen`, so
  there is no schema change: a new capture is `captura_revisar`, plus
  `:<codes>` with one letter per reason when there is something to check, in
  the existing `VARCHAR(32)` column. `lib/captures/origen.ts` is the only code
  that writes or parses these values. Confirming a capture, or saving it
  through the edit form with an amount above zero, turns it into `captura`,
  which clears the reasons. A capture saved at 0 € stays pending until it is
  saved with its euros. Captures saved before December 2026 keep the state they
  had: those without a doubt were stored as `captura` straight away. An entry
  from an agent uses `agente` in the same way; see the table of states below.
- **It fails closed.** Anything the reader does not positively recognise (a
  currency, a direction, a document label, a sign) becomes a review reason;
  it is never mapped to the common case.

## Saving rules

Nothing is saved when:

| Situation                                                | `reason`             |
| -------------------------------------------------------- | -------------------- |
| The model says it is not a payment (`otro`)              | `no_es_pago`         |
| A list of movements with none highlighted                | `varios_movimientos` |
| No amount                                                | `sin_importe`        |
| Amount not finite, euros above 50 000, or an unconverted | `importe_imposible`  |
| foreign amount above 10 000 000 units of its currency    |                      |
| No shop or counterparty                                  | `sin_comercio`       |
| The exact same image again (SHA-256 of the bytes)        | status `duplicate`   |
| The free vision model failed                             | status `unavailable` |

Otherwise the capture is saved and waits for the owner. It is a bare
`captura_revisar` when nothing below applies, and `captura_revisar:<codes>`
with every reason that does. An entry from an agent uses the same column:

| `origen`                  | What it is                                                                |
| ------------------------- | ------------------------------------------------------------------------- |
| `captura_revisar`         | A capture that waits, with nothing in particular to check                 |
| `captura_revisar:<codes>` | A capture that waits, with something to check                             |
| `captura`                 | A capture that the owner confirmed                                        |
| `agente_revisar:<codes>`  | An entry from an agent that waits, with something to check                |
| `agente`                  | An entry from an agent with nothing to check, or that the owner confirmed |

These are the reasons. "When" is about a capture, except in the last three rows.
An entry from an agent also uses `d`, `f`, `a`, `s`, `n` and `t`, and
[agent-api.md](agent-api.md) says when:

| Reason           | Code | Shown on the row           | When                                                                              |
| ---------------- | ---- | -------------------------- | --------------------------------------------------------------------------------- |
| `confianza`      | `c`  | Lectura poco segura        | The model's confidence is below 0.7 (0 when it gave none)                         |
| `duplicado`      | `d`  | Posible duplicado          | Same shop, whole amount and direction as an entry near that day; see "Duplicates" |
| `moneda`         | `m`  | see below                  | Any recognised foreign currency, or a euro read with two different amounts        |
| `sin_moneda`     | `u`  | Moneda no indicada         | No currency read, or one not recognised                                           |
| `fecha`          | `f`  | Fecha dudosa               | Date missing or in the future (today is used), or older than 60 days (kept)       |
| `lista`          | `l`  | Elegido de una lista       | A list of movements with one highlighted                                          |
| `documento`      | `k`  | Tipo de captura dudoso     | The document label is not one of the known ones                                   |
| `direccion`      | `r`  | Gasto o ingreso dudoso     | The direction is not recognised, or the printed sign contradicts it               |
| `importe_alto`   | `a`  | Importe alto               | The euro amount is above 1000 €                                                   |
| `compartido`     | `s`  | see below                  | The shared-account rule applies, or the read and the shop's history disagree      |
| `comercio_nuevo` | `n`  | Comercio nuevo             | No entry in the ledger is from this shop                                          |
| `categoria`      | `t`  | Comprueba la categoría     | See "Shop, category and platform"                                                 |
| `falta_importe`  | `i`  | Falta el importe           | Agent only: no amount was sent                                                    |
| `pago`           | `p`  | Comprueba la forma de pago | Agent only: no payment method was sent, and the shop is not known                 |
| `agente_dudoso`  | `g`  | El agente no estaba seguro | Agent only: the agent was not sure that it understood                             |

On the row, the shop is the title, and "Comida · Supermercado · Revolut" is
below it. Every row also says where it comes from: "Desde una captura", or
"Desde" and the name of the agent, such as "Desde Atlas". An older entry of an
agent says "Desde un agente", because its name was not kept then.
A capture with no reason shows nothing more than that.

Two reasons are worded by the entry they are on, on the row and in the
notification:

- `moneda`: "Falta el importe en euros" when the entry was stored at 0 €,
  "Comprueba el importe en euros" when a euro amount was stored.
- `compartido`: "Cuenta compartida: guardada la mitad" when it was stored
  on the shared account (as its half), "¿Cuenta compartida? Guardado entero"
  when it was stored in full under another platform than the shop's history
  suggests.

Details:

- **Euros only on explicit evidence.** Only €, `EUR` or "euro(s)" count as
  euros. No exchange rate is ever computed.
  - In euros, the shown amount is stored. If the read also carries a second
    euro amount more than a cent away, the capture is flagged `moneda` and
    the other figure kept in Nota ("Otro importe leído: 21,95 EUR"):
    two euro figures usually mean a foreign amount labelled EUR.
  - In a recognised foreign currency with a euro charge read, the euro charge
    is stored with the original in Nota ("Importe original: 23,80 USD"), and
    the capture is always flagged `moneda`: nothing proves the euro figure was
    on screen rather than worked out by the model. Confirming it is one tap on
    Confirmar.
  - Without a euro amount, or with no currency at all, the entry is saved
    with `cantidad` 0 and the shown amount only in Nota ("Importe
    original: 1.500,00 JPY", or "18,90 (moneda no indicada)"). The review
    list heads that row with the original amount and keeps Confirmar disabled
    until a euro amount above 0 is entered through Editar.
- **Statistics.** A pending entry at 0 €, from a capture or an agent, is a
  placeholder, not a 0 € purchase. One shared condition (`COUNTED_ENTRY_SQL` in
  `lib/captures/origen.ts`) leaves exactly those rows out of every count,
  average, minimum and list of transactions in analytics, `/api/stats`, the
  dashboard summary and the assistant's tools. Every other row, including
  manual or API rows at 0, is counted as before, so results for data saved
  before captures existed are unchanged. Sums are unaffected either way.
- **Direction.** The model reports two things: its judgement (`gasto`,
  `ingreso`) and the sign printed next to the amount (`signo`). Only exact
  labels and a short synonym list are recognised. A negative amount is read
  as its absolute value plus a minus sign. When the label is unknown the sign
  decides, else `Gasto`, and the capture is flagged either way. A refund is
  only compared with other incoming money when looking for duplicates.
- **Shared account.** The same rule as the form (`shouldSplitTransaction`),
  and the form's invariant: the stored platform decides the stored amount.
  The form doubles the amount of every entry on the shared account for
  display and halves it again on save, so such an entry must hold the half.
  - Stored on the shared account (or with a description naming it): the half
    is stored, exactly as the form stores it, with "mitad de 40,00 €" in
    Nota and the notification. Always flagged `compartido`.
  - Stored under any other platform: the full amount.
  - No bank screen prints the owner's label for the shared account, and the
    platform read off the screen wins over the shop's history, so the two can
    disagree: history says the shop is paid from the shared account and the
    screen says "BBVA" (stored in full under BBVA), or the reverse (stored as
    the half on the shared account). Either way the capture is flagged
    `compartido`, worded by which way it went, and the owner can switch the
    platform in the edit form, which then stores the right amount.
- **Nota.** Empty for a bank screen: its description would only say "Online
  transaction". A paper receipt keeps its description, and so does a screen
  whose description names the shared account, because that word makes the app
  store the half. The app's own notes ("Importe original: ...", "Otro importe
  leído: ...", "mitad de ...") go after it, joined with " · ". Nota holds 255
  characters, so the description is cut to 150 first and a note never is.
  `lib/captures/notes.ts` writes and reads these notes. Captures saved before
  December 2026 have them in Comercio, so readers look there second.
- **Duplicates.** The printed name and the shop it is filed under are compared
  with an entry's Comercio and with its Qué, and the best similarity counts.
  An entry that names no shop also matches when its Qué is the same as the
  capture's: only a warning, so weak evidence is enough. Whole payments are
  compared: the amount on screen, and twice the stored amount of an entry on
  the shared account. So the same payment is found whichever platform each copy
  is stored under, including entries typed by hand. Pending captures count
  here: two screenshots of one payment find each other. So do a screenshot and
  the same payment told to an agent.
  - An entry fits up to one day before or after the capture.
  - An entry of Recurrentes also fits when that day is right for its due date: from
    10 days before to 14 days after it, and no other due date of the payment is
    nearer. The bill of the 1st, saved on the 1st, is found by its screenshot of the
    4th. See [recurring-payments.md](recurring-payments.md).
  - A photo in "Nuevo registro" keeps its one day. There a match is the end, and it
    must not stop a real second purchase.
- **Concurrent captures.** The duplicate check and the insert run in one
  transaction holding a per-user advisory lock, so two different screenshots
  of one payment sent together are checked one after the other and the
  second is flagged. A save from an agent holds the same lock.
- **Date and time.** A time on screen is stored as that Madrid wall-clock
  time, unless that instant falls on the previous UTC day (Madrid's first
  hour after midnight, two in summer). Then, as without a time, the entry is
  date-only at UTC midnight of its Madrid day, which every list, analytics
  bucket and the edit form read as that day.
- **A date without a year.** Many bank apps print "29 nov". The model reports
  whether the year was printed, and when it was not the app takes the most
  recent year in which that day has come. The model's own year is not used:
  it was seen to be a year off.
- **Platform.** The bank or card named on screen, matched to one of the
  owner's existing `plataforma_pago` values when one clearly corresponds
  ("CaixaBank" to "Caixa", "BBVA" to "Tarjeta BBVA"), otherwise the bank's own
  name. A paper receipt uses the printed method (Visa, Efectivo...). With
  neither, the platform used most in the shop's last 10 confirmed entries, then
  `Tarjeta`.
- **What the model must return.** Only the shop and the amount. Every other
  field falls back to its "not seen" value, which always leads to the
  cautious reading above.
- **The image is never stored.** Only its hash, in `content_hash`.
- **One free model reads images: Groq's `qwen/qwen3.8-27b`.** There is no
  paid fallback in this flow, and no other free model:
  - _Privacy._ A screenshot can show an account number and people's names.
    Other free models may log what they are sent or train on it, and
    OpenRouter's free router picks one of them at random. Groq does not keep
    requests by default.
  - _Reliability._ Until December 2026 production relied on two free
    OpenRouter models. Both were overloaded at the same time, and captures
    failed.
  - _Limits._ Groq's free plan allows a little under two images a minute.
    Over the limit it says how many seconds to wait; the app waits and tries
    again, up to 50 s. After that the reply is "inténtalo en unos minutos" and
    nothing is saved. It allows about 50 images a day: 100 requests, but only
    200,000 tokens, and it counts about 4,000 for one image. Once those are
    used up, room for one more image comes back every half hour.

The in-app receipt form (`/api/ai/parse-receipt`) uses the same reader and the
same filing rules, so it opens with Comercio, Qué and Categoría filled in. It
is a prefill a person checks field by field before saving, so it keeps lighter
rules than the unattended endpoint:

- A receipt that prints no currency ("TOTAL 12,50") is taken as euros, as it
  always was, with no warning.
- It prefills `Gasto` unless the read is a recognised, uncontradicted income,
  and does not warn about the direction.
- It uses a time printed on the receipt when its date was read.
- It says nothing about a new shop or a doubtful category, and it writes none
  of the app's own notes in Nota.
- "Ya tienes esta entrada" stops the form, so it needs the shop's name to match;
  the same Qué is not enough.
- With no payment method printed and no history, the platform is `Efectivo`.
- It shows one warning line per reason, naming it (`receipt.reviewReasons`):
  a confidence below 0.5 ("La IA no estaba segura del importe"), a foreign
  currency ("El ticket no está en euros"), or two different euro amounts
  ("La IA ha leído dos importes en euros distintos").

## Shop, category and platform

The rules are in `lib/filing/file-entry.ts`. Comercio is the column `detalle2`,
Qué is `que`, Categoría is `tipo`. Only confirmed entries say how the owner
files something; a pending capture is the app's own guess. "Latest" means by
date, then by when it was saved.

**A usable Comercio** (`usableComercio`) is not empty, not only a number, and
not one of the app's own notes. An entry without one names no shop, and the
screens and messages then show its Qué.

**What the reader gets.** The prompt lists the owner's pairs of Categoría and
Qué, one per line ("Comida > Supermercado"): the pairs used on expenses and
income in the last 24 months, most used first. The list has at most 60 lines
and 1,600 characters, so a read stays within Groq's limit per minute. Only
these names are sent, no amounts and no shops. The reader answers with the shop
as printed, its short name, and one line of the list copied exactly. An owner
with no entries gets the standard categories instead.

**The shop.** The first rule that applies wins:

1. A confirmed entry came from an image with the same printed name: its
   Comercio, exactly as written there. The `merchants` table holds one row per
   printed name, and `finance_entries.merchant_id` links to it.
2. The printed name, or else the short one, is a Comercio in the ledger. Of
   several spellings, the one used most.
3. All words of a Comercio are in the printed name, and the reader picked the
   Categoría the owner uses there. "Carrefour" is found in "CARREFOUR EXPRESS".
   "Amazon" is not found in "Amazon Prime" when the reader picks a
   subscription.
4. A new shop: the short name, with the reason `comercio_nuevo`.

**Categoría and Qué.**

1. A known shop: the pair used most in its last 10 entries of the same kind
   (expense or income); on a tie, the latest. When fewer than half of them
   agree, the reason `categoria` is added.
2. A known shop with no entry of this kind, such as a first refund: the
   reader's pair, always with the reason `categoria`.
3. A new shop: the reader's pair.
4. When the reader's answer is not on the list: the owner's "Otros gastos", the
   shop as Qué, and the reason `categoria`.

For example, the ledger holds 12 entries at Mercadona, filed as Comida and
Supermercado and paid with Revolut. A screenshot prints "MERCADONA AVDA
DIAGONAL 0412", 43,20 € and no bank. It is saved as Comercio "Mercadona",
Categoría "Comida", Qué "Supermercado" and Plataforma "Revolut".

## Editing an existing entry

The capture work changed how the shared edit form turns its date and time
fields into the stored instant (`components/entry-date.ts`):

- The form shows and saves dates and times in the device's zone; when it is
  rendered on the server, it uses Europe/Madrid instead of the server's UTC.
- Saving an entry without changing its date or time writes the stored
  instant back exactly as it was, whatever else was edited. This matters for
  entries stored by the old form's rules: a typed 00:00 stored as Madrid
  midnight (the evening before in UTC), or a time inside the autumn clock
  change, would otherwise move when rebuilt from the fields.
- Only changing the date or the time computes a new instant: that wall-clock
  time in the device's zone, or UTC midnight of the day for 00:00, which is
  how the app stores a date-only entry.
- Nothing rewrites existing entries in the database. An entry changes only
  when the owner saves it, and then its instant changes only if they changed
  its date or time.

## Known limits

Left as they are for now.

- **The missing hour on the spring clock-change night.** On the last Sunday
  of March, Madrid's clocks jump from 02:00 to 03:00, so 02:00 to 02:59 does
  not exist that night. A time typed in that hour in the edit form is saved
  as another hour without a warning: 02:30 on 29 March 2026 is stored as
  01:30 UTC, which the form then shows as 03:30.
- **Receipt times when the owner is outside Spain.** The in-app receipt
  route fills the form's date and time in Madrid time: the time printed on
  the receipt, or Madrid's "now" when none was read. The form saves its
  fields in the browser's zone. In a browser outside Madrid's zone the saved
  instant is off by the difference: a receipt read at 22:30 UTC in winter is
  prefilled as 23:30 on that day, and a UTC browser saves 23:30 UTC instead of
  22:30 UTC. Manual entries are not affected; they use the browser's zone
  throughout.
- **Uploads above the hosting platform's body limit.** Vercel refuses a
  request body over 4.5 MB before the app runs, so the Shortcut gets
  Vercel's error instead of the app's JSON and iOS shows its own alert. The
  Shortcut's conversion to JPEG keeps a screenshot well below that.
- **No per-address limit before the key check.** The rate limit counts
  captures per user, after the API key is looked up; requests with wrong keys
  are not limited by address.
- **Images are checked by their first bytes only.** A file that starts like
  an image but is not a valid one passes the upload check and is sent to the
  model, which cannot read it, so nothing is saved.

## Deliberately left out

- **Direct bank connections** (PSD2 aggregators, scraping): accounts,
  consent renewals and a third party holding banking access, for one person
  who can take a screenshot.
- **Per-bank parsers or rules**: they break with every app redesign and never
  cover the next bank. The model reads any layout.
- **Storing images**: not needed once the facts are read, and a privacy
  liability.
- **Paid models**: a failed read costs a manual entry, never money.
- **Opening the app from the notification**: an installed PWA on iOS keeps its
  own session, separate from Safari, so a link would land signed out. The
  owner opens the PWA to review.

## Endpoint contract

`POST /api/v1/captures`

- Auth: `X-API-Key: <key>` or `Authorization: Bearer <key>`, the same keys as
  [the public entry API](public-entry-api.md), created on `/user`. A key for an
  agent does not work here.
- Body: `multipart/form-data` with the image in the field `image`. JPEG, PNG,
  WebP or HEIC, 4 MB at most (checked by content, not by the declared type).
  A body whose `Content-Length` is already above that, plus room for the
  multipart wrapping, gets the 413 without being read.
- Rate limit: 6 captures per minute per user.
- Time: a read takes 1 to 3 seconds, or up to 50 when it has to wait for
  Groq's limit; `maxDuration` is 60 s.
- Daily limit: over Groq's limit per day the app does not try again. The reply
  is a 503 `unavailable` at once, and `message` gives the time, in Madrid, from
  which there is room for one more image: "Límite diario de capturas alcanzado.
  Inténtalo a partir de las 17:21 o añádelo a mano. No se ha guardado nada."
  The time comes from the wait Groq sends; without one it says "más tarde". A
  wait of 45 s or less is waited out like any other. Ticket photos and test
  reads use up the same limit.

Every response is JSON with `status` and a Spanish `message` ready to show:

| HTTP | `status`        | When                                  | Extra fields                      |
| ---- | --------------- | ------------------------------------- | --------------------------------- |
| 201  | `saved`         | Saved, nothing in particular to check | `entry`, `review: []`, `model`    |
| 201  | `needs_review`  | Saved, with reasons to check          | `entry`, `review: [...]`, `model` |
| 200  | `duplicate`     | Same image already saved              | `entry` (the existing one)        |
| 422  | `unreadable`    | Nothing usable read                   | `reason`                          |
| 503  | `unavailable`   | The free vision model failed          |                                   |
| 401  | `unauthorized`  | Missing or invalid key                |                                   |
| 403  | `wrong_key`     | A key for an agent                    |                                   |
| 429  | `rate_limited`  | Over the limit                        | `retryAfter` (seconds)            |
| 400  | `invalid_image` | Not multipart, or no `image` field    |                                   |
| 413  | `invalid_image` | Larger than 4 MB                      |                                   |
| 415  | `invalid_image` | Not an image                          |                                   |
| 500  | `error`         | Unexpected failure, no entry saved    |                                   |

Both 201 answers mean that the entry waits in Registros > Capturas.

On a 500 no entry is saved. The printed name may already have its row in
`merchants`, which changes nothing: it only counts through a confirmed entry.

`review` holds any of the reasons in the table above. `reason` is one of
`no_es_pago`, `varios_movimientos`, `sin_importe`, `importe_imposible`,
`sin_comercio`.

Example (`saved`):

```json
{
  "status": "saved",
  "message": "Guardado: 43,20 € en Mercadona (Supermercado, Revolut). Confírmalo en Registros > Capturas.",
  "entry": {
    "id": "3f9c...",
    "fecha": "2026-12-06T13:32:00.000Z",
    "dia": "2026-12-06",
    "tipo": "Comida",
    "accion": "Gasto",
    "que": "Supermercado",
    "plataforma_pago": "Revolut",
    "cantidad": 43.2,
    "detalle1": "",
    "detalle2": "Mercadona",
    "origen": "captura_revisar",
    "confianza": 0.95
  },
  "review": [],
  "model": "qwen/qwen3.8-27b"
}
```

Example (`needs_review`):

```json
{
  "status": "needs_review",
  "message": "Guardado para revisar (falta el importe en euros): 1.500,00 JPY en Lawson, ayer. Revísalo en Registros > Capturas.",
  "entry": {
    "cantidad": 0,
    "detalle1": "Importe original: 1.500,00 JPY",
    "detalle2": "Lawson",
    "origen": "captura_revisar:m"
  },
  "review": ["moneda"]
}
```

cURL:

```bash
curl -X POST https://<your-deployment>/api/v1/captures \
  -H "X-API-Key: $FINANZAPP_KEY" \
  -F "image=@captura.jpg;type=image/jpeg"
```

## The Shortcut

In the Shortcuts app (action names as they appear in Spanish, English in
brackets):

1. Create a shortcut named "Guardar en FinanzApp".
2. In its details, turn on **Mostrar en hoja de compartir** (Show in Share
   Sheet) and set **Recibir** (Receive) to Images only.
3. **Convertir imagen** (Convert Image) to JPEG, medium quality, to stay under
   4 MB.
4. **Obtener contenido de URL** (Get Contents of URL) with the address shown on
   `/user`. Under "Mostrar más": method POST, request body **Formulario**
   (Form), a field of type File named `image` holding the converted image, and
   a header `X-API-Key` with the API key.
5. **Obtener valor del diccionario** (Get Dictionary Value) for the key
   `message`.
6. **Si** (If) the dictionary value **no tiene ningún valor** (does not have
   any value): **Mostrar notificación** (Show Notification) with the text
   "No se pudo guardar. Abre FinanzApp y añádelo a mano."
7. **De lo contrario** (Otherwise): **Mostrar notificación** with the
   dictionary value.

Shortcuts returns the body for error statuses too, so every JSON answer from
the endpoint becomes a notification that says what happened. Step 6 runs only
when the response is JSON without a `message`. Anything else stops the
Shortcut before step 6 and iOS shows its own error alert, which a Shortcut
cannot catch:

- a request that times out;
- a body that is not JSON, such as the platform's own error page when a
  request runs past `maxDuration`;
- an upload larger than the hosting platform accepts (4.5 MB on Vercel): it
  is refused before it reaches the app, so the app's 413 message never
  arrives;
- an iPhone that cannot reach the server.

**Back Tap.** Duplicate the shortcut and make **Hacer captura de pantalla**
(Take Screenshot) its first action, feeding **Convertir imagen**. Then in
Settings > Accessibility > Touch > Back Tap, pick Double Tap and choose the
copy. With the movement on screen, two taps on the back take the screenshot
and send it.

**Reviewing.** Open the installed app, then Registros > Capturas (the
Registros tab shows the number waiting). Every capture waits there, under "Por
revisar", together with the entries from an agent that have something to check.
The number counts both. Confirm, edit (the normal edit form, which returns to the
list) or delete each one.

## Checking the reader on real pictures

`pnpm captures:check` reads real screenshots with the real reader and compares
the answers with what a person wrote down. Run it after a change to the prompt
or the model:

```bash
pnpm captures:check <folder> [--pairs <file>] [--today YYYY-MM-DD] [--only 1.jpg,3.jpg] [--wait <seconds>]
```

- It needs `GROQ_API_KEY` in `.env.local`. Every picture costs one of the
  about 50 reads a day that production also uses. It waits 35 seconds between
  two pictures unless told otherwise.
- The pictures are private. Keep the folder outside this public repository.
- `<folder>/expected.json` holds the right answers. An empty text means "not on
  the screen"; a field left out is not checked; unknown keys are ignored:

  ```json
  {
    "rows": [
      {
        "file": "1.jpg",
        "impreso": "MERCADONA AVDA DIAGONAL 0412",
        "comercio": "Mercadona",
        "cantidad": 43.2,
        "fecha": "2026-12-06",
        "hora": "14:32",
        "categoria": "Comida",
        "que": "Supermercado"
      }
    ]
  }
  ```

- `cantidad` is what the app stores: the euro charge when the screen shows one.
- `--pairs` is a JSON list of `{ "categoria": "...", "que": "..." }` to offer to
  the reader. Without it, the pairs of `expected.json` are used.
- `--today` is the day the pictures are read as if they arrived. It decides the
  year of a date printed without one.
- It prints what differs for each picture and a total per field. The pair is
  shown but not counted: for a known shop the ledger decides. It ends with code
  1 when a counted field differs or a read fails, and it writes no file.

## Measured accuracy (December 2026)

These tables are history. The outcomes in them follow the rules of the day they
were measured.

### Groq on real screenshots

On 24 December 2026, `qwen/qwen3.8-27b` read 7 real payment screenshots from
different bank and card apps, several times each. Not every run recorded every
field:

- Amount: right in 23 of 23 reads.
- Shop as printed: right in 26 of 32 reads. Five errors were letters missing
  or added; one was a label on the screen instead of the shop. So check the
  shop's name before confirming.
- Day and month: right in 21 of 21 reads. The year was wrong in 2 of the
  first 14, both on a screen that prints no year. "A date without a year"
  above is the fix, and the 7 reads after it were all right.

### Earlier runs on invented screens

These runs used the free OpenRouter models that the app raced before it moved
to Groq.

Twelve synthetic 390x844 screens rendered from plain HTML (no bank logos or
branding, bank names as text only): a Spanish card payment "Hoy, 14:32", an
English USD payment with the euro charge shown, a GBP payment without euros, a
Spanish refund "Ayer", a list with nothing highlighted, a list with one
movement highlighted, a paper pharmacy ticket, a Catalan screen "dijous, 3 de
des.", a yen payment without euros, a Spanish payment with no currency symbol
("-18,90"), an incoming transfer worded "Entrada de fondos" with no sign, and
a 1.500,00 € payment.

Second run, after the fail-closed rules, through the real endpoint. It
predates two later rules that the reader and prompt do not affect: the USD
screen would now be `needs_review` (`moneda`) with the same entry, since
every foreign-currency capture is flagged, and the shared-account rule now
lets the stored platform decide the stored amount, adding `compartido` for
review when the screen and the shop's memory disagree about the shared
account.

| Screen                                         | Outcome                         | Entry                                                 |
| ---------------------------------------------- | ------------------------------- | ----------------------------------------------------- |
| USD with euro charge                           | `saved`                         | Uber Trip, 21,94 €, original 23,80 USD noted          |
| GBP, no euros                                  | `needs_review` (`moneda`)       | Starbucks, 0 €, "Importe original: 4,20 GBP"          |
| Refund "Ayer"                                  | `saved`                         | ZALANDO SE, Ingreso 29,95 €                           |
| List, nothing highlighted                      | `unreadable`                    | nothing saved                                         |
| List, one highlighted                          | `needs_review` (`lista`)        | Lidl, 18,47 €                                         |
| Pharmacy ticket                                | `saved`                         | FARMACIA LÓPEZ GARCÍA, 12,80 €, Visa                  |
| Catalan "dijous"                               | `saved`                         | BAR CELONI, 8,50 €, 3 Dec                             |
| Yen, no euros                                  | `needs_review` (`moneda`)       | Lawson, 0 €, "Importe original: 1.500,00 JPY"         |
| 1.500,00 €                                     | `needs_review` (`importe_alto`) | MediaMarkt, 1500 €                                    |
| "Hoy, 14:32", no currency, "Entrada de fondos" | `unavailable`                   | OpenRouter's free daily request quota ran out mid-run |

The three screens the endpoint could not read that day were read with the
same reader and saving rules by Groq `qwen/qwen3.8-27b` (not in the race):
Mercadona 43,20 € saved; "Farmacia Sol" saved at 0 € for review
(`sin_moneda`); Laura Pérez Gil saved as `Ingreso` 250 €. The same model read
the GBP screen's year as 2025 and a "+" sign on an unsigned amount; both were
caught (`fecha`, `direccion`), and it misspelled MediaMarkt, which the
`importe_alto` review surfaces.

First run, before these rules, model by model:

| Model                                 | Answered | Correct outcome and facts      |
| ------------------------------------- | -------- | ------------------------------ |
| `openrouter/free` (auto-router)       | 8 of 8   | 8 of 8                         |
| `nvidia/nemotron-3.5-super-vl:free`   | 7 of 8   | 7 of 7 (one timed out)         |
| `mimo-v2.5-free` (Opencode)           | 0 of 8   | API key expired                |
| Groq `llama-4-scout-17b-16e-instruct` | 0 of 8   | Model retired by Groq; removed |

"Correct" means merchant, euro amount, direction, date and the saving outcome
(saved, review reason, or refused list) all matched. Merchants come back as
printed ("Uber Trip", "ZALANDO SE"). One wrong value was seen: a model named a
bank that was not on screen; the prompt now asks for the bank only when its
name is written.
