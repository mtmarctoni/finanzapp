# Screenshot capture

Right after paying, the owner takes a screenshot of the movement in whatever
bank app they used and shares it with an Apple Shortcut. The Shortcut posts the
image to `POST /api/v1/captures`, FinanzApp reads the shop, amount and date
with a free vision model, saves the entry, and the Shortcut shows the reply as
a notification. The app is not opened on the happy path.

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
- **Review is a value of `origen`.** No schema change: confident captures are
  `captura`, doubtful ones `captura_revisar`. Confirming or editing one in the
  app turns it into `captura` and teaches the merchant memory, the same way a
  corrected receipt does.

## Saving rules

| Situation                                                | Result                                     |
| -------------------------------------------------------- | ------------------------------------------ |
| Confident read (confidence 0.7 or more), nothing odd     | Saved as `captura`                         |
| Confidence below 0.7                                     | Saved as `captura_revisar`                 |
| Same shop, amount and day already in the ledger (±1 day) | Saved as `captura_revisar` ("repetido")    |
| Foreign currency and no euro amount on screen            | Saved as `captura_revisar`, not converted  |
| Date missing or in the future (today is used)            | Saved as `captura_revisar`                 |
| Date older than 60 days (kept)                           | Saved as `captura_revisar`                 |
| A list of movements with one clearly highlighted         | Saved as `captura_revisar`                 |
| A list of movements with none highlighted                | Nothing saved                              |
| Not a payment, no amount, or no shop                     | Nothing saved, suggests adding it by hand  |
| The exact same image again (SHA-256 of the bytes)        | Nothing saved, "ya estaba guardada"        |
| Every free vision model failed                           | Nothing saved, "inténtalo en unos minutos" |

Details:

- **Amounts are euros.** If the screen shows both the foreign amount and the
  euro charge, the euro charge is saved and the original goes in `detalle2`
  ("Importe original: 23,80 USD"). If only the foreign amount is shown, it is
  stored as a visible placeholder with `detalle2` "Sin convertir: 4,20 GBP",
  marked for review, and the notification words it in that currency. No
  exchange rate is ever computed.
- **Direction.** Refunds and incoming money are `Ingreso`, everything else
  `Gasto`. A refund is only compared with other incoming money when looking
  for duplicates.
- **Date and time.** A time on screen is stored as that Madrid wall-clock
  time. Without one the entry is date-only (midnight UTC), which the records
  list shows without a time.
- **Platform.** The bank or card named on screen, matched to one of the
  owner's existing `plataforma_pago` values when one clearly corresponds
  ("CaixaBank" to "Caixa", "BBVA" to "Tarjeta BBVA"), otherwise the bank's own
  name. A paper receipt uses the printed method (Visa, Efectivo...). With
  neither, merchant memory, then `Tarjeta`.
- **Category.** Merchant memory first, then the model's proposal from the
  closed category list, as for receipts (`lib/receipts/resolve.ts`).
- **The image is never stored.** Only its hash, in `content_hash`.
- **Only free models.** The race uses the free vision models in
  `lib/ai/fallback.ts`; there is no paid fallback in this flow.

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
  [the public entry API](public-entry-api.md), created on `/user`.
- Body: `multipart/form-data` with the image in the field `image`. JPEG, PNG,
  WebP or HEIC, 4 MB at most (checked by content, not by the declared type).
- Rate limit: 6 captures per minute per user.
- Time: a read takes 7 to 25 seconds; `maxDuration` is 60 s.

Every response is JSON with `status` and a Spanish `message` ready to show:

| HTTP | `status`        | When                               | Extra fields                      |
| ---- | --------------- | ---------------------------------- | --------------------------------- |
| 201  | `saved`         | Saved as `captura`                 | `entry`, `review: []`, `model`    |
| 201  | `needs_review`  | Saved as `captura_revisar`         | `entry`, `review: [...]`, `model` |
| 200  | `duplicate`     | Same image already saved           | `entry` (the existing one)        |
| 422  | `unreadable`    | Nothing usable read                | `reason`                          |
| 503  | `unavailable`   | Every free vision model failed     |                                   |
| 401  | `unauthorized`  | Missing or invalid key             |                                   |
| 429  | `rate_limited`  | Over the limit                     | `retryAfter` (seconds)            |
| 400  | `invalid_image` | Not multipart, or no `image` field |                                   |
| 413  | `invalid_image` | Larger than 4 MB                   |                                   |
| 415  | `invalid_image` | Not an image                       |                                   |
| 500  | `error`         | Unexpected failure, nothing saved  |                                   |

`review` holds any of `confianza`, `duplicado`, `moneda`, `fecha`, `lista`.
`reason` is one of `no_es_pago`, `varios_movimientos`, `sin_importe`,
`sin_comercio`.

Example (`saved`):

```json
{
  "status": "saved",
  "message": "Guardado: 43,20 € en Mercadona (Supermercado).",
  "entry": {
    "id": "3f9c...",
    "fecha": "2026-12-06T13:32:00.000Z",
    "dia": "2026-12-06",
    "tipo": "Supermercado",
    "accion": "Gasto",
    "que": "Mercadona",
    "plataforma_pago": "Revolut",
    "cantidad": 43.2,
    "detalle1": "",
    "detalle2": "",
    "origen": "captura",
    "confianza": 0.95
  },
  "review": [],
  "model": "nvidia/nemotron-3.5-super-vl:free"
}
```

Example (`needs_review`):

```json
{
  "status": "needs_review",
  "message": "Guardado para revisar (falta el importe en euros): 4,20 GBP en Starbucks, el 3 dic. Revísalo en Registros > Capturas.",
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

Shortcuts returns the body for error statuses too, so every answer from the
endpoint becomes a notification that says what happened. Step 6 covers the
answers that do not come from it and carry no `message`: the platform's own
page when a request runs past `maxDuration`, or when the body is larger than
the platform accepts. If the iPhone cannot reach the server at all, Shortcuts
stops with its own error alert; a Shortcut cannot catch that.

**Back Tap.** Duplicate the shortcut and make **Hacer captura de pantalla**
(Take Screenshot) its first action, feeding **Convertir imagen**. Then in
Settings > Accessibility > Touch > Back Tap, pick Double Tap and choose the
copy. With the movement on screen, two taps on the back take the screenshot
and send it.

**Reviewing.** Open the installed app, then Registros > Capturas (the
Registros tab shows the number waiting). Confirm, edit (the normal edit form,
which returns to the list) or delete each one.

## Measured accuracy (December 2026)

Eight synthetic 390x844 screens rendered from plain HTML (no bank logos or
branding, bank names as text only): a Spanish card payment "Hoy, 14:32", an
English USD payment with the euro charge shown, a GBP payment without euros, a
Spanish refund "Ayer", a list with nothing highlighted, a list with one
movement highlighted, a paper pharmacy ticket, and a Catalan screen "dijous, 3
de des.". Each was read by each configured free vision model on its own, then
through the real endpoint.

| Model                                 | Answered | Correct outcome and facts      |
| ------------------------------------- | -------- | ------------------------------ |
| `openrouter/free` (auto-router)       | 8 of 8   | 8 of 8                         |
| `nvidia/nemotron-3.5-super-vl:free`   | 7 of 8   | 7 of 7 (one timed out)         |
| `mimo-v2.5-free` (Opencode)           | 0 of 8   | API key expired                |
| Groq `llama-4-scout-17b-16e-instruct` | 0 of 8   | Model retired by Groq; removed |

"Correct" means merchant, euro amount, direction, date and the saving outcome
(saved, review reason, or refused list) all matched. Merchants come back as
printed ("Uber Trip", "ZALANDO SE"). Through the endpoint all eight produced
the expected outcome. One wrong value was seen: a model named a bank that was
not on screen; the prompt now asks for the bank only when its name is written.
Candidates tried and not added: Groq `qwen/qwen3.8-27b` (three requests
refused for size, one year misread, which the date rule flagged) and
OpenRouter `google/gemma-4-31b-it:free` (rate-limited upstream on every call).
