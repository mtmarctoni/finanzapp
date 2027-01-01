# Saving entries through a personal agent

The owner tells a personal agent "15 euros on gas at Repsol". The agent sends it
to FinanzApp, and the entry is there, filed the way the owner files that shop.
When something has to be checked, the entry is saved too and waits in
Registros > Capturas with the reason.

An agent can do two things: read a guide, and save one entry at a time. It
cannot find, change or delete an entry. The owner does that in the app.

This document is for the owner. The agent reads its own description, which
lists every field and every answer:

```text
https://<your-deployment>/api/v1/agent/openapi.json
```

The description needs no key and holds nothing private. The reasons behind the
rules below are in
[the design](superpowers/specs/2026-12-25-agent-entries-design.md).

## Make a key

1. Open Perfil > Claves API.
2. Write a name, such as the name of the agent.
3. Turn on "Para un agente: guarda movimientos" and press "Crear llave".
4. Copy the key now. It is shown only once. Below it is the address of the
   description, with its own copy button.

A key for an agent starts with `fa_agent_`. It opens only `/api/v1/agent`, and no
other key opens that address. Make one key for each agent: "Revocar" then stops
one agent and leaves the others working.

## Connect Muse

Copy this text into Muse, with the address of your own deployment. The last line
is only for a person who keeps such a page in Notion; leave it out otherwise.

```text
Make a custom connector for my expense diary, FinanzApp. Its description is at https://<your-deployment>/api/v1/agent/openapi.json.
It needs an API key in the header X-API-Key. Ask me for it in your private prompt, never in the chat.
First call getGuide, which changes nothing, and tell me how many payment methods you see.
Then save the connection as a skill called FinanzApp, and use it whenever I say that I spent or received money.
Before you save, read my Notion page "FinanzApp": it has my own words for shops and tags.
```

Another agent that reads an OpenAPI description connects the same way.

## An agent that is already connected

The field `frase` is newer than the rest, so an agent from before it does not
send it. Everything works without it. To get your own words next to each entry,
copy this text into the agent:

```text
The description of FinanzApp at https://<your-deployment>/api/v1/agent/openapi.json has a new field, frase.
Read the description again. From now on, send my own words in frase every time you save, word for word.
```

## What the agent gets to see

- **The guide:** today's date and time in Madrid, and the names of your
  categories, payment methods, shops, tags and people. It also says how many
  entries wait for you. It holds no amounts.
- **An answer to a save:** the entry that was saved. When it may be a duplicate,
  also the other entry.

## How an entry is filled in

What the agent sends is kept. FinanzApp fills in the rest from your own entries;
an entry that still waits does not count for this.

- **Shop.** Found by its name and written the way you write it. "Amazon Prime" is
  not "Amazon": a name inside another name is a new shop.
- **Category.** The usual one at that shop. With a new shop, or with no shop, it
  is "Otros gastos".
- **Payment method.** The usual one at that shop, or else the one you use most.
- **Day and time.** Today and now, in Madrid. For another day without a time,
  only the day is stored.
- **Shared account.** The agent sends the whole payment and FinanzApp stores your
  half, as the form does.

## What FinanzApp keeps

For each entry that an agent saves, FinanzApp also keeps:

- **Who saved it:** the name of the key, as you wrote it in Perfil > Claves API.
  It stays when you revoke the key.
- **What the agent sent:** the text of the request, up to 4,000 characters. A key
  in that text is taken out.
- **What you said:** the field `frase` of that request, with your own words. It
  does not change how the entry is filed.

Open the entry in Registros to read it, in the row "Historial". There you see
what you said, what the agent sent and what FinanzApp filled in. A deleted entry
is gone from Registros, but what was kept about it stays in the database.

## What waits for you

An entry with nothing to check is finished at once. Otherwise it waits in
Registros > Capturas, with one or more of these reasons:

| What the list says                   | When                                                                                                                                                                                                                                                                    |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Falta el importe                     | No amount was sent. The entry is stored with 0 € and cannot be confirmed without its euros                                                                                                                                                                              |
| Comercio nuevo                       | No entry of yours is from this shop                                                                                                                                                                                                                                     |
| Comprueba la categoría               | A category was sent that you never used at this known shop. Without a known shop: one you did not use in the last 24 months                                                                                                                                             |
| Comprueba la categoría               | No category was sent, and there is no shop, the shop is new, fewer than half of its last 10 entries agree, or it only has entries of the other kind (such as a first refund)                                                                                            |
| Comprueba la forma de pago           | No payment method was sent, and no entry of yours is from this shop                                                                                                                                                                                                     |
| Cuenta compartida: guardada la mitad | No payment method was sent, and FinanzApp chose the shared account                                                                                                                                                                                                      |
| Posible duplicado                    | An entry of the same day and the same kind (expense or income) has the same amount and a shop with the same or a similar name. When one of the two names no shop, the same Qué is enough. An entry of Recurrentes also fits on the days that are right for its due date |
| Fecha dudosa                         | The day is more than 60 days ago                                                                                                                                                                                                                                        |
| Importe alto                         | The amount is above 1,000 €                                                                                                                                                                                                                                             |
| El agente no estaba seguro           | The agent said that it was not sure it understood                                                                                                                                                                                                                       |

## What is refused

A mistake that the agent can correct is refused, and nothing is saved. The answer
names the field and, for a list, the values it takes.

- The body is not JSON, or holds a list of purchases. Each purchase is one
  request.
- A field has a name that FinanzApp does not know, or a value of the wrong form.
- There is no amount, no shop and no category.
- The amount is not above 0 €, is above 50,000 €, or has more than two decimals.
- The shop is only a number.
- The day is in the future, or the time is more than 10 minutes ahead of now.
- The category is not one of yours. A new Qué under one of your categories is
  allowed, and waits.
- The payment method or the person is not one of yours. A new tag is allowed, and
  the answer says that it is new.

FinanzApp keeps such a try too, with what was sent and what was answered. The same
goes for a save above the 100 of a day. It keeps at most 100 tries a day for each
key, so an agent that repeats a mistake cannot fill the database. No screen shows
them yet.

## Limits

- 60 requests a minute for each key.
- 100 saves a day for each key. A refused request and a repeated one do not
  count here. Without Upstash Redis each server process counts for itself, so both
  limits are then less exact.
- The same `Idempotency-Key` with the same content on the same day, from the same
  key, saves nothing and answers with the first entry. So an agent can repeat a
  request when the line breaks.
- The server log also says which key saved which entry, with the reasons, but
  only for a short time. FinanzApp itself keeps who saved an entry; see
  [What FinanzApp keeps](#what-finanzapp-keeps). The log holds no shops, no
  amounts and no phrases.

## Examples

The guide:

```bash
curl https://<your-deployment>/api/v1/agent/guide \
  -H "X-API-Key: $FINANZAPP_AGENT_KEY"
```

"3 euros in Mercadona with Revolut". Mercadona is a known shop, so the entry is
finished:

```bash
curl -X POST https://<your-deployment>/api/v1/agent/entries \
  -H "X-API-Key: $FINANZAPP_AGENT_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 5f0c2b1e-7a57-4a0e-9d55-0f6f3f1f8a11" \
  -d '{ "importe": 3, "comercio": "Mercadona", "pago": "Revolut", "frase": "3 euros in Mercadona with Revolut" }'
```

```json
{
  "status": "saved",
  "message": "Guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut).",
  "entry": {
    "id": "3f9c...",
    "importe": 3,
    "comercio": "Mercadona",
    "categoria": "Comida > Supermercado",
    "pago": "Revolut",
    "dia": "2026-12-25",
    "hora": "18:30",
    "accion": "Gasto",
    "nota": null,
    "etiquetas": [],
    "dato": null,
    "quien": "Yo",
    "por_revisar": false,
    "motivos": []
  }
}
```

"15 euros on gas at Repsol". The category that was said wins over the usual one:

```bash
curl -X POST https://<your-deployment>/api/v1/agent/entries \
  -H "X-API-Key: $FINANZAPP_AGENT_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "importe": 15, "comercio": "Repsol", "categoria": "Coche > Gasolina", "frase": "15 euros on gas at Repsol" }'
```

"5 for parking, cash". A category that you already use needs no shop:

```bash
curl -X POST https://<your-deployment>/api/v1/agent/entries \
  -H "X-API-Key: $FINANZAPP_AGENT_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "importe": 5, "categoria": "Coche > Parking", "pago": "Efectivo", "frase": "5 for parking, cash" }'
```

"1,200 yen for ramen". FinanzApp converts no currency, so the entry waits until
you enter the euros:

```bash
curl -X POST https://<your-deployment>/api/v1/agent/entries \
  -H "X-API-Key: $FINANZAPP_AGENT_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "categoria": "Comida > Restaurantes", "nota": "1.200 JPY", "frase": "1,200 yen for ramen" }'
```
