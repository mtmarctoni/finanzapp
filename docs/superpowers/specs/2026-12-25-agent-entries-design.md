# Record an expense by telling a personal agent

## Why

To record a purchase the owner opens the app and fills in the amount, the day,
the shop, the category and the payment method. It takes minutes, so it is
forgotten or left for later.

The owner already has personal agents on the phone: Muse (Meta) and Dot
(ChatGPT). The wish: say "I just spent 15 euros on gas in the Repsol fuel station
right now", and the entry is there, as the owner would have filed it.

An agent is good at understanding speech. It does not know how the owner files
things. FinanzApp does: it already files a screenshot by looking at the owner's
last entries at that shop. So the agent says what happened, and FinanzApp decides
how it is filed.

Today that is not possible. `POST /api/v1/entries` can only create. It wants
every field, stores the entry as finished, turns the category "Comida" into
"Restaurantes" and moves a date older than 30 days to this year.

## Goals

- One sentence to an agent becomes a correct entry, without opening the app.
- An entry is saved also when something is missing. It then waits for review
  and says why, as captures do today.
- The agent can find, correct and delete an entry the person talks about.
- Any agent that can call a web address can use it, with one key per agent.
- No extra cost: no AI call in FinanzApp, no paid service.

## Non-goals

- An iPhone Shortcut or button. The owner does not want one.
- Questions about spending ("how much this month?").
- Investments, Cripto, Caja fuerte and Recurrentes. The agent can find an
  investment entry, but not create, change or delete it.
- Several purchases in one request. The agent sends one request for each.
- Exchange rates.
- An MCP server or a sign-in screen for agents (see Approaches).
- Any change for the keys and requests that `POST /api/v1/entries` and
  `POST /api/v1/captures` take today.
- Bringing back a deleted entry on the server.

## Anti-goals

- "Done", and nothing was saved.
- A wrong amount, day or shop that looks right.
- An agent that changes or deletes something the person did not mean.
- Two places that say the same thing. They will disagree one day.

## Constraints

- **The repository is public.** Shops, habits, names, keys and the address of
  the site never go into code, tests, docs or commits. Examples are invented.
- **No database change.** `origen` (32 characters) and `content_hash` are enough.
- **What an agent reads leaves FinanzApp.** It goes to the company that runs the
  agent (Meta, OpenAI). So an answer holds only what was asked for, and the guide
  holds names, never amounts.
- **Previews are private,** so an agent can only be tried on production, after
  the merge.

## Approaches

### How the agent reaches FinanzApp

- **A. An address of its own for agents, described in a file they can read
  (picked).** The file is an OpenAPI description, the usual format for this.
  Muse builds its own connection from it. The field names are the words of the
  app, and a key for agents opens only this address.
- B. Extend `POST /api/v1/entries`. One address less, but its fields are called
  `detalle1` and `detalle2`, and a full request must keep its old behaviour. One
  address would then follow two sets of rules.
- C. An MCP server with a sign-in, the way ChatGPT's own connectors work.
  ChatGPT Plus cannot connect to someone's own server directly, and Muse does not
  need it. It can be added later on top of the same code.
- D. An iPhone Shortcut. The owner does not want it.

### Where the knowledge lives

- **A. How a shop is filed stays in FinanzApp. The owner's words and habits are on
  a Notion page (picked).** The page says which shop "el súper de abajo" is and
  when to use a tag. All agents can read it, and add to it when asked. It does not
  say that Mercadona is food: FinanzApp knows that from the last entries there.
- B. Everything in Notion, and the agent decides. The page gets old, and after a
  correction in the app it says something else.
- C. The rules in a text field in Perfil. It needs a database change, and the
  agents cannot add to it.

## Design

### 1. What the agent can do

All under `/api/v1/agent`. JSON in, JSON out.

| Action | Request                | What it does                                         |
| ------ | ---------------------- | ---------------------------------------------------- |
| Guide  | `GET /guide`           | The owner's lists and today's date                   |
| Save   | `POST /entries`        | Saves one purchase or income                         |
| Find   | `GET /entries`         | Lists entries, newest first                          |
| Read   | `GET /entries/{id}`    | One entry                                            |
| Change | `PATCH /entries/{id}`  | Changes only the fields that are sent                |
| Delete | `DELETE /entries/{id}` | Deletes one entry and answers with everything it had |

The guide holds the owner's Categorías, the "Categoría > Qué" lines of the last
24 months, the payment methods, the shops, the tags and the people, each with the
most used first. It also gives the day, the weekday and the time in Madrid, and
how many entries wait for review.

`GET /openapi.json` describes all this. It needs no key and holds no private
data. It says in its first lines that FinanzApp only writes down purchases that
already happened and never moves money. Without that, an agent's safety check
may take "expense" for a payment and refuse.

### 2. The fields

The same names in a request, in an answer and in a change, so what an agent
reads it can send back.

| Field       | Meaning                                                      | Left out when saving     |
| ----------- | ------------------------------------------------------------ | ------------------------ |
| `importe`   | Euros, the whole payment                                     | 0 €, and it waits        |
| `comercio`  | The shop, as the person said it                              | No shop                  |
| `categoria` | "Coche > Gasolina": Categoría and Qué, as the guide lists it | The app decides          |
| `pago`      | Payment method, as the guide lists it                        | The usual one there      |
| `dia`       | `2026-12-25`, in Madrid                                      | Today                    |
| `hora`      | `18:30`, in Madrid                                           | Now, if the day is today |
| `accion`    | `Gasto` or `Ingreso`                                         | `Gasto`                  |
| `nota`      | Free text                                                    | Empty                    |
| `etiquetas` | List of tags                                                 | None                     |
| `dato`      | `{ "valor": 45.2, "unidad": "L" }`                           | None                     |
| `quien`     | Who paid, as the guide lists it                              | "Yo"                     |
| `dudoso`    | `true` when the agent is not sure it understood              | `false`                  |

At least one of `importe`, `comercio` and `categoria` is needed.

The description tells the agent when to send three of them:

- `categoria` when the person said what they bought or how to file it. Not when
  they only named the shop.
- `comercio` for a name. Not for "a bar". A nickname is first looked up on the
  Notion page.
- `nota` for something the person wants to keep and that has no field.

An answer also has `id`, `por_revisar` (`true` while it waits), `motivos` (what to
check, in Spanish) and, on the shared account, `mi_parte` (the half that counts
for the owner).

### 3. How a new entry is filled in

What the agent sends is kept. What it leaves out, the app fills in.

- **Shop.** Looked up by its name, as for a screenshot, and stored in the owner's
  spelling. The app does not remember other names for it. Speech can be misheard:
  "it wasn't Repsol, it was Cepsa" must not teach it that Repsol is Cepsa.
- **Categoría and Qué.** Left out at a shop the app knows: as the owner usually
  files it. Left out anywhere else: "Otros gastos", and it waits. A Categoría the
  owner does not have is refused. A new Qué under one they have is allowed, and
  it waits: a first visit to a physiotherapist is "Salud > Fisioterapia".
- **Payment.** Left out: the usual one at that shop, else the owner's most used
  one, and then it waits.
- **Shared account.** The same rule as the form: when the payment method is
  "joyntlanda", or the note holds that word, the agent sends the whole payment
  and the app stores half.
- **Day and time.** Stored as captures store them, so the entry shows on the day
  the person meant, also just after midnight.
- **Tags.** The owner's spelling is kept. A new tag is allowed, and the answer
  says that it is new.

### 4. Finished, waiting or refused

One rule: **a mistake the agent can fix is refused. Something only the person can
answer is saved, and waits.** Everything else is finished at once, with no
confirmation. Captures keep their own rule: each of them waits.

**It waits** in Registros > Capturas when:

| What happened                                                                   | What the list says                   |
| ------------------------------------------------------------------------------- | ------------------------------------ |
| No amount                                                                       | Falta el importe                     |
| The app has never seen the shop                                                 | Comercio nuevo                       |
| No category sent, and no shop, a new shop, or a shop that is filed in many ways | Comprueba la categoría               |
| The category sent was never used at this known shop, or never used at all       | Comprueba la categoría               |
| No payment method sent, and none known for this shop                            | Comprueba la forma de pago           |
| No payment method sent, and the usual one there is the shared account           | Cuenta compartida: guardada la mitad |
| Same shop (or same Qué when no shop is named), same amount, same day            | Posible duplicado                    |
| More than 60 days ago                                                           | Fecha dudosa                         |
| More than 1,000 €                                                               | Importe alto                         |
| The agent sent `dudoso`                                                         | El agente no estaba seguro           |

Without a shop, a category that the owner already uses is enough: "5 euros
parking, cash" is finished. For a possible duplicate the answer also holds the
other entry, so the agent can ask "is it the same one?". The limit is the same
day, not one day more as for captures: the same coffee every morning is no
duplicate.

**It is refused,** and nothing is saved, when a field has the wrong form, the
day is in the future, the amount is not above 0 or is above 50,000 €, or the
category, the payment method or the person is not on the owner's lists. The
answer names the field and gives the allowed values, so the agent can correct it
and send it again.

### 5. The same request twice

An agent repeats a request when the line breaks. It can send an
`Idempotency-Key`: a name it makes up for one purchase. The same key with the
same content on the same day saves nothing and answers with the first entry. The
day and the content count too: an agent that always sends the same key must not
lose tomorrow's coffee.

### 6. Find, change, delete

- **Find:** words (as in the search box), days from and to, amount from and to,
  category, tag, and "only the ones that wait". 10 at a time, 50 at most.
- **How far back:** an agent can change or delete an entry of the last 60 days,
  and any entry that waits. Older ones are changed in the app.
- **Change:** the answer holds the entry before and after, so the agent can say
  what changed. A known shop sent without a category also changes Categoría and
  Qué to the usual ones there. A finished entry stays finished.
- **A waiting entry is checked again after a change,** as if it were new. "It was
  21.40" finishes an entry that only lacked its amount. A misheard 2,140 does
  not: it waits with "Importe alto". A category or a payment method that was
  corrected is no longer in doubt.
- **`revisado: true`** says that the person agrees with the entry. It settles the
  doubts the entry already had, also together with a change. A doubt that comes
  up only now still makes it wait. It is refused while the amount is 0 €. A
  capture that waits is finished only this way.
- **The same value sent back** changes nothing and is never refused. An agent may
  send back the whole entry that it read.
- **Delete:** one at a time. The answer holds all fields, so the agent can save
  it again if the person regrets it. The description tells the agent to read the
  entry to the person first and wait for a yes.

### 7. Answers

`status`, `message`, and `entry` when there is one. The names of the statuses
follow `POST /api/v1/captures`. `message` is one Spanish sentence that the agent
can say, for example:

- "Guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut)."
- "Guardado para revisar (comercio nuevo): 12,00 € en Bar Luna (Ocio > Bares,
  Revolut). ¿Está bien?"
- "No conozco la forma de pago «cash». No se ha guardado nada. Usa una de estas:
  Efectivo, Revolut."

Every answer is JSON, also when the database is down. A message about an error
always says that nothing was saved, or that nothing was changed.

### 8. Keys

- In Perfil > Claves API a switch "Para un agente" makes a key that starts with
  `fa_agent_`. The start of the key is its type. It cannot be changed
  afterwards, because the whole key is hashed.
- An agent key opens only `/api/v1/agent`. Every other key opens only what it
  opens today. The wrong key gets a clear answer that says which one is needed.
- After making an agent key, the screen shows the key and the address of the
  description, each with its copy button.
- Limits for each key: 60 requests a minute, and 100 saves, 50 changes and 10
  deletes a day. An agent also reads web pages and mails, and a text there can try
  to trick it. These limits and the 60 days above keep the damage small.
- The server log keeps which key changed or deleted which entry, without shops or
  amounts. The app itself does not show that an agent changed an entry that the
  owner typed. That would need a database change.
- "Revocar" stops one agent at once and leaves the others working.

```text
Claves API                                      2 activas
[ Muse                              ]  [ Crear llave ]
[x] Para un agente: guarda, cambia y borra movimientos

  Guarda esta llave ahora
  fa_agent_4c1e...                         [Copiar llave]
  Dirección para el agente
  https://<your-deployment>/api/v1/agent/openapi.json
                                       [Copiar dirección]
```

### 9. In the app

- `origen` gets `agente` (finished) and `agente_revisar:<codes>` (waits), next
  to the values for captures. Confirming keeps the source: `agente_revisar`
  becomes `agente`, never `captura`, which means "read from an image".
- Registros > Capturas lists them with the captures, under "Por revisar" and
  "Recientes", so the owner sees what an agent saved. Each row says where it came
  from. The text on top no longer says "desde capturas de tu banco" only.
- A waiting entry with 0 € stays out of the counts, as for captures.

```text
Por revisar                                             1
Bar Luna                                        -12,00 €
Ocio · Bares · Revolut                             25 dic
Comercio nuevo                             Desde un agente
[Confirmar]  [Editar]  [Eliminar]
```

### 10. Outside this repository

**The Notion page.** Its text is private and is not kept here. It has four parts:

1. What it is: the name of the skill, and that the key is not on this page.
2. My words: which shop "el súper de abajo" is, and that "cash" is Efectivo. The
   agent adds a new one when the person corrects a nickname and agrees.
3. Tags: which ones, and when.
4. What to do: if something is missing, save it anyway and ask once. After
   saving, say in one line what was saved. Before deleting, ask.

**Muse.** The owner gives it the address of the description, types the key when
Muse asks for it in its private prompt, and tells it to save the connection as a
skill and to read the Notion page. The first call is the guide, which changes
nothing. `docs/agent-api.md` holds this as text to copy.

**Dot.** It has no private place for a key yet (December 2026). It needs a small
private plugin on ChatGPT Sites that keeps the key and passes the calls on.
ChatGPT can build it from the same description. Reports differ on whether a
personal account may save through such a plugin, so it is tried first with
invented data.

## Examples

"Known" means that the owner has confirmed entries at that shop.

| The person says                                    | The agent sends                                                 | Result                                                                    |
| -------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| "3 euros in Mercadona with Revolut"                | `importe` 3, `comercio` Mercadona, `pago` Revolut               | Finished, filed as usual for Mercadona                                    |
| "15 euros on gas at Repsol"                        | `importe` 15, `comercio` Repsol, `categoria` Coche > Gasolina   | Finished. Not filed as butane, also when that is the usual                |
| "8 euros for a sandwich at Repsol"                 | `importe` 8, `comercio` Repsol, `categoria` Comida > Bocadillos | Waits: that category was never used at Repsol                             |
| "12 at Bar Luna" (new)                             | `importe` 12, `comercio` Bar Luna                               | Waits: new shop, category, payment                                        |
| "8 at Carrefour Express" (only Carrefour is known) | `importe` 8, `comercio` Carrefour Express                       | Waits: new shop, category, payment. "Amazon Prime" is not "Amazon" either |
| "5 for parking, cash"                              | `importe` 5, `categoria` Coche > Parking, `pago` Efectivo       | Finished, without a shop                                                  |
| "I was at Mercadona", then "it was 21.40"          | `comercio` Mercadona, then a change with `importe` 21.4         | Waits with 0 €, then finished                                             |
| "40 at Mercadona, shared account"                  | `importe` 40, `comercio` Mercadona, `pago` Joyntlanda           | Finished with 20 €                                                        |
| "It wasn't Repsol, it was Cepsa" (known)           | A change with `comercio` Cepsa                                  | Categoría and Qué as usual for Cepsa. The next "Repsol" is still Repsol   |
| "Put it in Ocio > Bares, the rest is right"        | A change with `categoria` and `revisado: true`                  | Finished                                                                  |
| "1,200 yen for ramen"                              | `categoria` Comida > Restaurantes, `nota` "1.200 JPY"           | Waits with 0 € until the euros are known                                  |
| The same purchase, later also as a bank screenshot | `POST /api/v1/captures`, as today                               | The capture waits as a possible duplicate                                 |

## Who decided what

The owner: an address that creates, changes and deletes, for entries only; talk
to a personal agent such as Muse or Dot; no iPhone button; the agent makes its
own skill; the knowledge for the agents in Notion; save also when something is
missing, and mark it for review; no paid API.

Proposed here. The owner approved the design on 2026-12-25:

- A new address for agents. The old ones stay as they are.
- A clear expense is finished at once. Only a doubtful one waits.
- A shop the app has never seen waits, until the owner has confirmed it once.
- How a shop is filed stays in FinanzApp. Nicknames, tags and habits are in
  Notion.
- An agent can change or delete only entries of the last 60 days or entries that
  wait, 50 and 10 a day. The app does not show such a change.
- Investments stay in the app.
- Step 3 of the captures design ("It reads the text") stays separate. It is
  about bank screenshots, this is about speech.

## Traps for the builder

- `normalizeCategory`, `autoCorrectFecha` and `applyTimezoneShift` must not touch
  these entries. They cause the wrong category, year and hour of today.
- `fileEntry` handles a known shop by history alone. Here a category that was
  sent wins, and history only decides whether the entry waits.
- Do not call `recordMerchantSeen` for a spoken name. `findShop` follows that link
  before it looks for a shop with the name, also for bank screenshots.
- The checks for a new entry are needed again for a stored one (section 6). Build
  them in step 1 so that step 2 can use them.
- A spoken entry and the screenshot of the same payment can arrive together. Both
  must hold the same lock (`withCaptureLock`) while they look for a duplicate.
- `PENDING_ORIGEN_PATTERN` matches only `captura_revisar`. It is also bound as a
  parameter in `lib/ai/tools.ts`. `promoteCapture` writes `captura`.
- `agente` is not in `IMAGE_ORIGENES`: that list is for entries that may hold the
  shop in Qué.
- The three new reasons need letters that are not used yet.
- The review list finds "guardada la mitad" through the note "mitad de …" that
  captures write. These entries have no such note. Use the payment method.
- `updateEntryById` replaces the whole entry, and `deleteEntryById` does not say
  whether there was one.
- The stored amount on the shared account is half, and only for a `Gasto`. A
  change of `importe`, `pago`, `nota` or `accion` must start from the whole
  payment, as the edit form does.
- Today every key that starts with `fa_` is accepted. The old addresses must
  refuse `fa_agent_`.
- The limits per day are exact only with Upstash Redis. Without it each server
  process counts for itself. Check before step 2 that production has it.
- The list of 60 pairs is cut to fit the prompt of the image model. The guide can
  hold more.
- `lib/` may not import from `app/`.
- After the deploy, check from a server that a request without a browser gets
  through. Bot protection on Vercel could stop it.

## Steps

Steps 1 and 2 are one draft pull request each. Step 1 is useful without step 2.

1. **Save.** Agent keys, guide, save, description, the review list,
   `docs/agent-api.md`. The owner can start with Muse after this.
2. **Correct.** Find, read, change, delete, and their limits.
3. **Notion and Muse.** No code. The page is written with the owner.
4. **Dot.** No code here. Its own yes from the owner first.

There is no migration. If something goes wrong, revoking the key stops it.

## Tests

- Unit tests for every row of the tables above, with invented shops.
- Database tests in `__tests__/integration`: filing by history, the same request
  twice, a spoken entry and its screenshot, both kinds of waiting entries out of
  the shop history, and Repsol still Repsol after a correction to Cepsa.
- The existing tests of `/api/v1/entries` and `/api/v1/captures` pass unchanged.
- A test that fails when the description and the code disagree.
- Each key type is refused at the other addresses.
- Browser: make an agent key, save with it, see the entry in Capturas, confirm it.

Done when the owner tells Muse on the phone about five real purchases, and all
five are in the app as the owner would have filed them, or wait with the right
reason.

## Left to the builder

- File layout, the shared code with captures, and the SQL.
- The wording of messages, reasons and the description, in the style above.
- How long the lists of the guide are.
- The names of the search parameters and of the statuses that captures lack.
- How the review list shows where an entry came from.
- Commit split, following `AGENTS.md`.
