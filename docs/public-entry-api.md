# Public Entry API

This endpoint lets a third-party app create a normal finance entry in FinanzApp.

It is designed for tools like `n8n`, `Zapier`, `Make`, custom scripts, or mobile shortcuts.

To save an entry from a screenshot instead of from JSON, use
`POST /api/v1/captures` with the same API key; see
[screenshot-capture.md](screenshot-capture.md).

A personal agent, such as Muse, has its own address and its own kind of key; see
[agent-api.md](agent-api.md).

## Endpoint

- Method: `POST`
- URL: `/api/v1/entries`

Local example:

```text
http://localhost:3000/api/v1/entries
```

## Authentication

You must send a valid API key.

Supported headers:

```http
X-API-Key: <your_api_key>
```

or

```http
Authorization: Bearer <your_api_key>
```

Create and manage keys from the user page in the app. The start of a key says
what it opens:

| Key         | How it is made                | What it opens                            |
| ----------- | ----------------------------- | ---------------------------------------- |
| `fa_agent_` | With "Para un agente" on      | Only `/api/v1/agent`                     |
| `fa_`       | Without it, as all older keys | `/api/v1/entries` and `/api/v1/captures` |

## Content Type

Send JSON:

```http
Content-Type: application/json
```

## Single Entry Body

Expected JSON body:

```json
{
  "fecha": "2026-04-26T20:15:00.000Z",
  "tipo": "Salario",
  "accion": "Ingreso",
  "que": "Trabajo",
  "plataforma_pago": "Transferencia",
  "cantidad": 2500.5,
  "detalle1": "optional",
  "detalle2": "optional",
  "quien": "Yo"
}
```

### Required fields

- `fecha`: ISO 8601 datetime string
- `tipo`: string, 1 to 255 chars
- `accion`: one of `Ingreso`, `Gasto`, `Inversión`
- `que`: string, 1 to 255 chars
- `plataforma_pago`: string, 1 to 255 chars
- `cantidad`: positive number, rounded to cents. For `joyntlanda` in
  `plataforma_pago`, send the whole amount: the app stores half of it, to half a
  cent (`12.51` is stored as `6.255`).

### Optional fields

- `detalle1`: free note ("Nota" in the app). String, `null`, or omitted. The
  word `joyntlanda` in it still halves the amount, as before.
- `detalle2`: the merchant ("Comercio" in the app). String, `null`, or
  omitted.
- `quien`: string, defaults to `Yo`
- `tags`: array of strings, at most 20 tags of up to 40 characters each.
  Blank and repeated tags are dropped. Two tags that differ only in case or
  accents are the same tag, and the spelling you already have is kept.
- `dato_valor`: a measured number, such as kilometres or kWh. A JSON number
  (`1750`, `365.573`) or `null`, never a string. The app's form, unlike the
  API, reads a comma or a dot as the decimal mark, so there "1.750" means
  1,75; it shows its reading under the field before saving.
- `dato_unidad`: the unit of `dato_valor`, such as `km`. String of 1 to 32
  chars, or `null`. Send `dato_valor` and `dato_unidad` together or not at
  all.

See [entry-fields.md](entry-fields.md) for what each field means.

### Example with tags and a dato

```json
{
  "fecha": "2026-12-08T09:30:00.000Z",
  "tipo": "Transporte",
  "accion": "Gasto",
  "que": "Gasolina",
  "plataforma_pago": "Tarjeta",
  "cantidad": 62.4,
  "detalle2": "Repsol",
  "tags": ["viaje amsterdam"],
  "dato_valor": 172,
  "dato_unidad": "km"
}
```

## Batch Body

You can also create multiple entries in one request.

```json
{
  "entries": [
    {
      "fecha": "2026-04-26T20:15:00.000Z",
      "tipo": "Salario",
      "accion": "Ingreso",
      "que": "Trabajo",
      "plataforma_pago": "Transferencia",
      "cantidad": 2500.5,
      "quien": "Yo"
    },
    {
      "fecha": "2026-04-26T20:20:00.000Z",
      "tipo": "Comida",
      "accion": "Gasto",
      "que": "Cena",
      "plataforma_pago": "Tarjeta",
      "cantidad": 18.9
    }
  ]
}
```

Batch limits:

- minimum: `1` entry
- maximum: `100` entries

Batch writes are transactional. If one entry fails, none are inserted.

## Success Response

### Single entry success

Status:

```http
201 Created
```

Body:

```json
{
  "success": true,
  "data": {
    "id": "71b63e4c-5ef2-47b1-8928-8cbc1cb6c2fe",
    "fecha": "2026-04-26T20:15:00.000Z",
    "tipo": "API Verification",
    "accion": "Ingreso",
    "que": "Final verification call",
    "plataforma_pago": "Webhook",
    "cantidad": "42.5",
    "detalle1": "final-disposable-verification",
    "detalle2": "public-endpoint-doc-pass",
    "quien": "Yo",
    "tags": [],
    "dato_valor": null,
    "dato_unidad": null
  }
}
```

### Batch success

Status:

```http
201 Created
```

Body:

```json
{
  "success": true,
  "data": [
    {
      "id": "entry-id-1",
      "fecha": "2026-04-26T20:15:00.000Z",
      "tipo": "Salario",
      "accion": "Ingreso",
      "que": "Trabajo",
      "plataforma_pago": "Transferencia",
      "cantidad": "2500.5",
      "detalle1": null,
      "detalle2": null,
      "quien": "Yo",
      "tags": [],
      "dato_valor": null,
      "dato_unidad": null
    }
  ]
}
```

## Error Responses

### Invalid or missing API key

Status:

```http
401 Unauthorized
```

Body:

```json
{
  "error": "Unauthorized",
  "message": "Invalid or missing API key. Provide it via X-API-Key header or Authorization: Bearer <key>."
}
```

### A key for an agent

Status:

```http
403 Forbidden
```

Body:

```json
{
  "error": "Forbidden",
  "message": "This key is for agents and opens only /api/v1/agent. Use a key made without \"Para un agente\"."
}
```

### Invalid JSON body

Status:

```http
400 Bad Request
```

Body:

```json
{
  "error": "Bad Request",
  "message": "Invalid JSON body."
}
```

### Invalid tags or dato

Status:

```http
400 Bad Request
```

Sent when `tags`, `dato_valor` or `dato_unidad` is not valid: a tag that is
not a string, more than 20 tags, a tag over 40 characters, or only one of
the two dato fields. `message` says what to fix, and `issues` lists every
problem found.

Body:

```json
{
  "error": "Bad Request",
  "message": "dato_valor and dato_unidad must be sent together",
  "issues": [
    {
      "path": "dato_valor",
      "message": "dato_valor and dato_unidad must be sent together"
    }
  ]
}
```

### Validation error

Sent when any other field is not valid.

Status:

```http
422 Unprocessable Entity
```

Body:

```json
{
  "error": "Validation Error",
  "message": "Request body failed validation.",
  "issues": [
    {
      "path": "cantidad",
      "message": "cantidad must be a positive number"
    }
  ]
}
```

### Rate limit exceeded

Status:

```http
429 Too Many Requests
```

Body:

```json
{
  "error": "Rate limit exceeded",
  "message": "Too many requests. Please try again in 60 seconds.",
  "retryAfter": 60
}
```

## Rate Limit Headers

Successful requests return rate-limit headers:

```http
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 59
X-RateLimit-Reset: 1767171717
```

Current limit:

- `60` requests per minute per API key

## cURL Example

```bash
curl -X POST http://localhost:3000/api/v1/entries \
  -H "Content-Type: application/json" \
  -H "X-API-Key: fa_your_real_key_here" \
  -d '{
    "fecha": "2026-04-26T20:15:00.000Z",
    "tipo": "Salario",
    "accion": "Ingreso",
    "que": "Trabajo",
    "plataforma_pago": "Transferencia",
    "cantidad": 2500.5,
    "detalle1": "webhook-run-001",
    "detalle2": "zapier",
    "quien": "Yo"
  }'
```

## JavaScript Example

```js
const response = await fetch('http://localhost:3000/api/v1/entries', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': process.env.FINANZAPP_API_KEY,
  },
  body: JSON.stringify({
    fecha: new Date().toISOString(),
    tipo: 'Salario',
    accion: 'Ingreso',
    que: 'Trabajo',
    plataforma_pago: 'Transferencia',
    cantidad: 2500.5,
    detalle1: 'webhook-run-001',
    detalle2: 'n8n',
    quien: 'Yo',
  }),
});

const data = await response.json();

if (!response.ok) {
  throw new Error(JSON.stringify(data));
}

console.log(data);
```

## Verified Behavior

This endpoint was verified live against the real app runtime and database:

- invalid key returns `401`
- valid key returns `201`
- created entry is persisted in `finance_entries`
- API key `last_used_at` is updated on success
- response returns confirmation payload with created entry data

## Operational Notes

- Revoke any key immediately if it leaks
- Use one key per integration when possible
- Use `detalle1` to attach an external run ID for traceability; `detalle2` is
  the merchant
- If you need idempotency later, add an external reference field or dedupe layer on top
