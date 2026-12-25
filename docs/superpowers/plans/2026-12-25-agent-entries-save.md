# Agent Entries, Step 1: Save. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner tells a personal agent "15 euros on gas at Repsol", and the entry is in FinanzApp, filed as the owner files it, or waiting in Registros > Capturas with the reason.

**Architecture:** A new address, `/api/v1/agent`, with its own kind of key. `lib/agent/` checks the request, fills in what is missing from the owner's own entries (`lib/filing/`), decides whether the entry is finished or waits, and saves it under the same lock as captures. One set of zod schemas is the check of the request, the type of the answers and the source of the OpenAPI description, so the three cannot disagree.

**Tech Stack:** Next.js 16 route handlers, React 19, TypeScript, zod 4 (`z.toJSONSchema`), `@vercel/postgres`, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-agent-entries-design.md`

**Scope:** step 1 of the spec's "Steps", one draft pull request. Step 2 (find, change, delete) gets its own plan after step 1. Where the spec gives a rule for a change, nothing is built here except what step 2 needs from step 1: `waitingReasons`, `fileSpoken` and `toAgentEntry` take plain values, never the request.

## Global Constraints

- The repository is public. Only invented shops, amounts and names in code, tests, docs and commits. Never a key or the address of the site: write `https://<your-deployment>`.
- No database migration, no new dependency, no paid service, no AI call.
- `POST /api/v1/entries` and `POST /api/v1/captures` keep working exactly as today for the keys they accept today. `__tests__/api/v1/entries.test.ts` and `__tests__/api/v1/captures.test.ts` pass unchanged.
- Never call `normalizeCategory`, `autoCorrectFecha`, `applyTimezoneShift` or `recordMerchantSeen` for these entries, and store no `merchant_id`.
- What an agent sends is kept. A mistake it can fix is refused; something only the person can answer is saved and waits.
- Every answer is JSON. A message about an error always says "No se ha guardado nada."
- The guide holds names, never amounts. The log holds the key id, the entry id, the status and the reasons, never a shop or an amount.
- Texts for people are Spanish, exactly as quoted here. The description for agents is English.
- `lib/` never imports from `app/`. `components/` and `hooks/` import only the files of `lib/` that `.dependency-cruiser.js` lists.
- Jest runs every file under `__tests__` as a test, so a shared helper file cannot live there. A test that needs the fake ledger has its own copy.
- Only the local Docker database and the test user. Never a production or Neon address in `.env.local`.
- Commits follow `AGENTS.md`: conventional, scope mandatory, no `--no-verify`. Use pnpm. Before each commit, `pnpm check` and the task's Jest files pass. `pnpm lint` can fail for no reason through a shell wrapper: `pnpm exec oxlint --deny-warnings` is the same check.
- `next dev` adds a block to `AGENTS.md`. Restore it with `git checkout -- AGENTS.md` before a commit.

## Review Focus

1. "Ten to twelve", said five minutes after midnight. Without a check it is stored at 23:50 of the new day, one day late, and looks right. It is refused, with the hint to send the day. Test in Task 5.
2. A field with the wrong name, such as `cantidad` for `importe`. It is refused with the right names, never saved without an amount. Test in Task 5.
3. An entry that was read and is sent back whole, with its nulls, its empty texts and its answer-only fields. It is taken, never refused. Test in Task 5.
4. Shops without a letter in the name: "24/7" is found again, and "365", which the app reads as a number and not as a shop, is refused with a hint. Tests in Tasks 4 and 5.
5. The same request twice at the same moment, and a spoken entry together with the screenshot of the same payment: one entry, and two entries with the second one marked. Test in Task 10.

## Decisions the spec leaves open

- **Until step 2 an agent cannot correct anything.** So the message of a waiting entry ends with "Revísalo en Registros > Capturas." and not with "¿Está bien?". The description tells the agent never to send a corrected purchase again, because that makes a second entry. For the same reason the switch says "Para un agente: guarda movimientos". Step 2 brings the texts of the spec.
- **A time later than now is refused,** as a future day is. Ten minutes are allowed, for a clock that runs ahead.
- **`importe` is `null` in an answer** while it is not known, never 0.
- **Known shop, sent without a category, but only used for the other kind** (a first refund at a shop with purchases): the usual pair there, and it waits with "Comprueba la categoría".
- **No shop and no category:** "Otros gastos", with Qué "Otros".
- **A new account** gets the standard categories, "Tarjeta" and "Efectivo", and "Yo".
- **"Never used at all"** means: not in the "Categoría > Qué" lines of the last 24 months. At a known shop every line ever used there counts.
- **Old addresses, agent key:** 403, not 401, so the text can say which key is needed. It costs no database query, because the start of the key is its type.

## File Structure

| New file                                                             | What it is responsible for                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `lib/api-key-kind.ts`                                                | Which kind of key a text is, and which keys a request carries                         |
| `hooks/use-origin.ts`                                                | The address the app runs at (moved out of `components/captures/shortcut-setup.tsx`)   |
| `lib/filing/shops.ts`                                                | Shops in the ledger by name, and what is usual there (moved out of `file-entry.ts`)   |
| `lib/filing/file-spoken.ts`                                          | Files a purchase that was said: shop, Categoría, Qué, payment, and what is in doubt   |
| `lib/entries/limits.ts`                                              | 60 days, 1,000 € and 50,000 € (moved out of `lib/captures/decide.ts`)                 |
| `lib/agent/schema.ts`                                                | The zod schemas: request, entry, guide, answers. The only place that lists the fields |
| `lib/agent/request.ts`                                               | Checks the form of a request, with one sentence for each mistake                      |
| `lib/agent/lists.ts`, `lib/agent/repo.ts`                            | The owner's lists: the guide, and "is this on the list?" The queries only agents need |
| `lib/agent/checks.ts`                                                | Finished or waiting, and why. Pure                                                    |
| `lib/agent/entry.ts`, `lib/agent/messages.ts`                        | A stored entry as the agent sees it. The sentences the agent can say                  |
| `lib/agent/save.ts`                                                  | One request in, at most one entry out                                                 |
| `lib/agent/http.ts`                                                  | Key, limit per minute and JSON for every outcome                                      |
| `lib/agent/openapi.ts`                                               | The description, made from the schemas                                                |
| `app/api/v1/agent/{guide,entries,openapi.json,[[...path]]}/route.ts` | The addresses. The last one answers every unknown address with JSON                   |
| `docs/agent-api.md`                                                  | How to connect an agent, and what waits or is refused                                 |

## Order of the work

| Round | Unit               | Tasks | Needs                                                                          |
| ----- | ------------------ | ----- | ------------------------------------------------------------------------------ |
| 1     | Keys               | 1     |                                                                                |
| 1     | Marks and list     | 2, 3  |                                                                                |
| 1     | Filing             | 4     |                                                                                |
| 1     | Request            | 5     |                                                                                |
| 2     | Lists and save     | 6, 7  | All of round 1                                                                 |
| 3     | Addresses and docs | 8, 9  | Lists and save                                                                 |
| 4     | Real database      | 10    | Addresses                                                                      |
| 5     | Browser            | 11    | Key screen, addresses. Alone: a build makes database tests run over their time |

No two units of one round change the same file.

---

### Task 1: Keys for agents, and the screen that makes them

**Files:**

- Create: `lib/api-key-kind.ts`, `hooks/use-origin.ts`
- Modify: `lib/api-keys.ts:85` and `:100`, `lib/api-auth.ts:24`, `lib/api-validation.ts:96`, `app/api/api-keys/route.ts:28`
- Modify: the `if (!auth)` branch of `app/api/v1/entries/route.ts` and of `app/api/v1/captures/route.ts`
- Modify: `components/api-key-manager.tsx`, `components/captures/shortcut-setup.tsx:16`
- Test: `__tests__/lib/api-key-kind.test.ts`, `__tests__/lib/api-auth-agent.test.ts`, `__tests__/api/v1/wrong-key.test.ts`, `__tests__/components/api-key-manager-agent.test.tsx`, and new cases in `__tests__/lib/api-keys.test.ts` and `__tests__/api/api-keys.test.ts`

**Interfaces:**

- Produces:

```ts
// lib/api-key-kind.ts. No imports, so tests that replace lib/api-auth still get the real one.
export const AGENT_KEY_PREFIX = 'fa_agent_';
export function isAgentKey(key: string): boolean;
/** The keys a request carries, in the order they are tried: X-API-Key, then Bearer. No empty ones. */
export function sentKeys(request: Request): string[];

// lib/api-keys.ts
export async function createAgentApiKey(
  userId: string,
  name: string,
): Promise<ApiKeyWithPlaintext>;

// lib/api-auth.ts
/** As today, but never with an agent key. */
export async function authenticateApiRequest(
  request: Request,
): Promise<ApiAuthContext | null>;
/** Only with an agent key. */
export async function authenticateAgentRequest(
  request: Request,
): Promise<ApiAuthContext | null>;

// hooks/use-origin.ts
/** `window.location.origin`; '' while the page is rendered on the server. */
export function useOrigin(): string;
```

Decisions:

- `createApiKey(userId, name)` keeps its two parameters; a test pins the call. Both functions share one inner function that takes the prefix.
- `CreateApiKeySchema` gets `agente: z.boolean().optional()`.
- The two old routes import `isAgentKey` and `sentKeys` from `lib/api-key-kind`, not from `lib/api-auth`: their existing tests replace that module.
- 403 of `/api/v1/entries`: `{ error: 'Forbidden', message: 'This key is for agents and opens only /api/v1/agent. Use a key made without "Para un agente".' }`
- 403 of `/api/v1/captures`: `{ status: 'wrong_key', message: 'Esta clave es para un agente. Para las capturas crea otra sin «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.' }`
- Screen: a `Checkbox` with the label "Para un agente: guarda movimientos", under the name and the button as in the spec's picture. Off by default, and off again after a key is made. The request is `{ name, agente: true }` when ticked and exactly `{ name }` when not.
- The screen may not import `lib/api-key-kind`. It remembers that the box was ticked when the key was made.
- For an agent key the box "Guarda esta llave ahora" also shows "Dirección para el agente", the address `<origin>/api/v1/agent/openapi.json` and the button "Copiar dirección". Toast: "Dirección copiada", "Dásela a tu agente. La clave, solo cuando te la pida en privado."

- [ ] **Step 1: Write the failing key tests**

```ts
// api-key-kind.test.ts
it('tells the kind by the start of the key', () => {
  expect(isAgentKey('fa_agent_0a1b')).toBe(true);
  expect(isAgentKey('fa_0a1b')).toBe(false);
});
it('reads both headers, X-API-Key first, and drops an empty key', () => {
  expect(sentKeys(request({ 'x-api-key': 'a', authorization: 'Bearer b' }))).toEqual(['a', 'b']);
  expect(sentKeys(request({ authorization: 'Bearer ' }))).toEqual([]);
});

// api-auth-agent.test.ts: jest.mock('@/lib/api-keys'); verifyApiKey accepts every key
it('never opens an old address with an agent key', async () => {
  expect(await authenticateApiRequest(request({ 'x-api-key': 'fa_agent_1' }))).toBeNull();
  expect(verifyApiKey).not.toHaveBeenCalled();
});
it('still tries the other key of the same request', async () => {
  const both = request({ 'x-api-key': 'fa_agent_1', authorization: 'Bearer fa_2' });
  expect(await authenticateApiRequest(both)).toEqual(AUTH);
  expect(verifyApiKey).toHaveBeenCalledWith('fa_2');
});
it('opens the agent address only with an agent key', async () => {
  expect(await authenticateAgentRequest(request({ 'x-api-key': 'fa_1' }))).toBeNull();
  expect(await authenticateAgentRequest(request({ authorization: 'Bearer fa_agent_1' }))).toEqual(AUTH);
});

// wrong-key.test.ts: the real lib/api-auth and both POST handlers
it.each(['entries', 'captures'])('%s: 403 for an agent key, with the text above', …);
it.each(['entries', 'captures'])('%s: 401 without a key, as before', …);
```

In `api-keys.test.ts`: `createAgentApiKey` gives a `plaintext` like `/^fa_agent_[0-9a-f]{64}$/` and stores only its hash. In the route test: `{ name: 'Muse', agente: true }` calls `createAgentApiKey('user-123', 'Muse')` and not `createApiKey`.

- [ ] **Step 2: Write the failing screen tests**

```tsx
it('asks for an agent key only when the box is ticked, and unticks it afterwards', async () => {
  // name "Muse", tick, "Crear llave"; the answer holds plaintext 'fa_agent_secret'
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ name: 'Muse', agente: true });
  expect(screen.getByRole('checkbox', { name: 'Para un agente: guarda movimientos' })).not.toBeChecked();
});
it('shows and copies the address next to an agent key', async () => {
  expect(screen.getByText('http://localhost/api/v1/agent/openapi.json')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Copiar dirección' }));
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith('http://localhost/api/v1/agent/openapi.json');
});
it('shows no address next to any other key', …);
```

- [ ] **Step 3: Run them, see them fail**

Run: `pnpm exec jest api-key api-auth wrong-key`
Expected: FAIL, `Cannot find module '@/lib/api-key-kind'`.

- [ ] **Step 4: Implement, and run again**

Run: `pnpm exec jest api-key api-auth wrong-key shortcut __tests__/api/v1`
Expected: PASS, with `__tests__/api/v1/{entries,captures}.test.ts`, `__tests__/lib/api-auth.test.ts` and `__tests__/components/api-key-manager.test.tsx` unchanged.

- [ ] **Step 5: Commit** in two parts: `feat(auth): make keys that open only the address for agents`, `feat(settings): make a key for an agent and show it the address`

---

### Task 2: Marks for entries that an agent saved

**Files:**

- Modify: `lib/captures/origen.ts`, `lib/captures/messages.ts`, `lib/captures/repo.ts:54`, `lib/entries/repo.ts:565`
- Test: `__tests__/lib/captures-origen.test.ts`, `__tests__/lib/captures-messages.test.ts`
- Change with the behaviour: `__tests__/lib/entries-repo-captures.test.ts:29` and `:35`, `__tests__/api/counted-entries.test.ts:68`

**Interfaces:**

- Produces:

```ts
// lib/captures/origen.ts
export const PENDING_ORIGEN_PATTERN = '%\\_revisar%'; // both kinds, for every query that already uses it
export type ReviewReason =
  | /* today's 12 */ 'falta_importe'
  | 'pago'
  | 'agente_dudoso';
/** `agente`, or `agente_revisar:<codes>` when there is something to check. */
export function agentOrigen(reasons: readonly ReviewReason[]): string;
export function isFromAgent(origen: string | null | undefined): boolean;
// parseOrigen reads both kinds, with the same result as today.

// lib/captures/messages.ts, today's private `describe` and the loop inside `reviewMessage`
export interface EntrySummary {
  /* today's Summary */ sinImporte?: boolean;
}
/** "43,20 € en Mercadona, ayer"; "sin importe en Mercadona"; "ingreso sin importe de Zalando". */
export function describeEntry(entry: EntrySummary, today: string): string;
/** "comercio nuevo, comprueba la categoría" */
export function reasonWords(
  reasons: readonly ReviewReason[],
  ctx: ReasonContext,
): string;
```

| New reason      | Letter | In the list                | In a message               |
| --------------- | ------ | -------------------------- | -------------------------- |
| `falta_importe` | `i`    | Falta el importe           | falta el importe           |
| `pago`          | `p`    | Comprueba la forma de pago | comprueba la forma de pago |
| `agente_dudoso` | `g`    | El agente no estaba seguro | el agente no estaba seguro |

Decisions:

- `promoteCapture` keeps the source: `SET origen = split_part(origen, '_revisar', 1)`. Its other conditions stay, `cantidad > 0` included.
- `listCaptures`: "Recientes" are `captura` and `agente`. The pending half needs no change.
- `IMAGE_ORIGENES` stays as it is: `agente` was not read from an image.

- [ ] **Step 1: Write the failing tests**

```ts
it('is finished with nothing to check, and waits otherwise', () => {
  expect(agentOrigen([])).toBe('agente');
  expect(agentOrigen(['falta_importe', 'pago', 'agente_dudoso'])).toBe('agente_revisar:ipg');
});
it('fits the VARCHAR(32) column with every reason at once', () => {
  expect(agentOrigen(ALL).length).toBeLessThanOrEqual(32);
});
it('reads both kinds the same way', () => {
  expect(parseOrigen('agente')).toEqual({ kind: 'reviewed' });
  expect(parseOrigen('agente_revisar:n')).toEqual({ kind: 'pending', reasons: ['comercio_nuevo'] });
});
it.each([['agente', true], ['agente_revisar:n', true], ['captura', false], ['captura_revisar', false], ['manual', false], [null, false]])(
  'isFromAgent(%p) is %p', …);
it('the pattern matches both kinds that wait, and no finished one', () => {
  expect(like('agente_revisar:n', PENDING_ORIGEN_PATTERN)).toBe(true);
  expect(like('captura_revisar', PENDING_ORIGEN_PATTERN)).toBe(true);
  expect(like('agente', PENDING_ORIGEN_PATTERN)).toBe(false);
});
it('describes an entry without an amount', () => {
  expect(describeEntry({ ...ENTRY, cantidad: 0, sinImporte: true }, TODAY)).toBe('sin importe en Mercadona');
});
```

- [ ] **Step 2: Run them, see them fail.** Run: `pnpm exec jest captures-origen captures-messages`. Expected: FAIL, `agentOrigen is not a function`.
- [ ] **Step 3: Implement.** Then change the two tests that pin the old SQL: `"SET origen = split_part(origen, '_revisar', 1)"`, and `'%\\_revisar%'` where they had `'captura\\_revisar%'`.
- [ ] **Step 4: Run** `pnpm exec jest captures origen counted-entries entries-repo tools`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(entries): mark the entries that an agent saved`

---

### Task 3: Registros > Capturas lists them

**Files:**

- Modify: `components/captures/capture-list.tsx`, `app/records/captures/page.tsx`
- Test: `__tests__/app/captures-page.test.tsx`, `__tests__/components/capture-list.test.tsx` (its rows get `desde`, and line 117 the new text)

**Interfaces:**

- Consumes: `isFromAgent`, `parseOrigen`, `reviewLabel` from Task 2
- Produces: `CaptureRow.desde: string`, "Desde un agente" or "Desde una captura", on every row of both lists, at the end of the line with the reasons.

Decisions:

- An agent's row shows its Nota (`notas: [detalle1]`), because "1.200 JPY" is there. A capture's row shows only the app's own notes, as today. `original` is always `null` for an agent's row.
- `mitad` of an agent's row comes from `shouldSplitTransaction(plataforma_pago, detalle1, accion)`; there is no note "mitad de …".
- Texts. On top: "Movimientos guardados desde capturas de tu banco o por un agente. Los de «Por revisar» esperan hasta que los confirmes o los edites." Nothing waits: "Nada pendiente. Todo está revisado." Without an amount: "Se guardó sin importe en euros. Añádelo con Editar: al guardarlo, queda confirmado."

- [ ] **Step 1: Write the failing tests**

```ts
it('says that an agent saved it, and shows its note', async () => {
  expect(await rowOf({ origen: 'agente_revisar:in', cantidad: 0, detalle1: '1.200 JPY' })).toMatchObject({
    desde: 'Desde un agente',
    reasons: ['Falta el importe', 'Comercio nuevo'],
    notas: ['1.200 JPY'],
    original: null,
  });
});
it('knows the half of an agent entry by its payment method', async () => {
  const row = await rowOf({ origen: 'agente_revisar:s', plataforma_pago: 'Joyntlanda', cantidad: 20, detalle1: null });
  expect(row.reasons).toEqual(['Cuenta compartida: guardada la mitad']);
});
it('says that a capture is one', async () => {
  expect(await rowOf({})).toMatchObject({ desde: 'Desde una captura' });
});
// capture-list.test.tsx
it('shows where each row came from, also when it is finished', () => {
  render(<CaptureList pending={[PENDING]} recent={[{ ...RECENT, desde: 'Desde un agente' }]} />);
  expect(screen.getByText('Desde una captura')).toBeInTheDocument();
  expect(screen.getByText('Desde un agente')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run them, see them fail.** Run: `pnpm exec jest captures-page capture-list`
- [ ] **Step 3: Implement, and run again.** Expected: PASS.
- [ ] **Step 4: Commit** `feat(records): list what an agent saved under Capturas`

---

### Task 4: File a purchase that was said

**Files:**

- Create: `lib/filing/shops.ts`, `lib/filing/file-spoken.ts`
- Modify: `lib/filing/file-entry.ts` (use the moved functions), `lib/filing/repo.ts`, `lib/filing/pairs.ts:50`, `lib/receipts/dedupe.ts`
- Test: `__tests__/lib/filing-file-spoken.test.ts`, new cases in `__tests__/lib/receipts-dedupe.test.ts` and `__tests__/lib/filing-pairs.test.ts`

**Interfaces:**

- Produces:

```ts
// lib/filing/shops.ts, moved from file-entry.ts
export interface Shop { comercio: string; spellings: string[]; veces: number }
/** Two names of one shop have the same key. "24/7" has no normalised name, so its own spelling is the key. */
export function shopKey(name: string): string; // normalizeMerchantName(name) || foldName(name)
export function groupShops(used: readonly UsedComercio[]): Map<string, Shop>; // by shopKey
export function usualPair(entries: readonly FiledEntry[]): { item: FiledEntry; count: number } | null;
export function usualPayment(entries: readonly FiledEntry[]): string; // '' when there are none

// lib/filing/repo.ts
/** Every Categoría and Qué ever confirmed at this shop. */
export async function listPairsAt(comercios: readonly string[], userId: string): Promise<Pair[]>;

// lib/filing/pairs.ts: without limits, the 60 lines and 1,600 characters of today
export function buildPairList(used: readonly UsedPair[], limits?: { pairs: number; chars: number }): Pair[];

// lib/filing/file-spoken.ts
export interface SpokenInput {
  userId: string;
  /** The shop as it was said; '' when none was named. */
  comercio: string;
  accion: 'Gasto' | 'Ingreso';
  /** What was sent, in the owner's spelling; null to let the app decide. `used`: on the owner's list. */
  categoria: { pair: Pair; used: boolean } | null;
  /** What was sent, in the owner's spelling; '' to let the app decide. */
  pago: string;
  /** The owner's most used payment method, for a shop without one. */
  pagoHabitual: string;
}
/** Each of them is a `ReviewReason` too. Written out here, because Task 2 adds `pago` there in the same round. */
export type SpokenDoubt = 'comercio_nuevo' | 'categoria' | 'pago' | 'compartido';
export interface SpokenFiling extends Pair {
  comercio: string;
  plataforma_pago: string;
  review: SpokenDoubt[]; // in this order
}
export async function fileSpoken(input: SpokenInput): Promise<SpokenFiling>;

// lib/receipts/dedupe.ts, on ReceiptCandidate
/** Days between the two at most. 1 when left out, as for a screenshot. */
maxDayDifference?: number;
```

Decisions:

- **Which shop,** the first that applies: 1. a shop in the ledger with the same `shopKey`; 2. the shop that a confirmed entry from an image with this printed name has (`listComerciosByPrintedName`, only read); 3. a new shop, in the words that were said. A name inside another name is never enough. The owner's own name goes before the link, so a corrected entry can never turn "Repsol" into "Cepsa".
- **Filed in many ways** = fewer than half of the last 10 entries of the same kind agree, the rule of `fileEntry`.
- **Shared account:** `compartido` when `pago` was not sent and `shouldSplitTransaction(<the payment the app picked>, '', accion)`.
- **Duplicates:** with `que` set, the same Qué counts when either of the two names no shop. A screenshot always names one, so nothing changes for captures.
- `file-entry.ts` and `dedupe.ts` keep their behaviour for screenshots and tickets. Their existing tests pass unchanged.

- [ ] **Step 1: Write the failing filing tests.** Mock `@/lib/filing/repo` with a small ledger, as `filing-file-entry.test.ts` does: Mercadona 10 times "Comida > Supermercado" with Revolut; Repsol 8 times "Casa > Butano" and 2 times "Coche > Gasolina" with Tarjeta; Bazar 10 times with 4 different pairs, none more than 4 times; Ferretería Sol with Joyntlanda; "24/7"; Amazon and Carrefour once each. `otherExpensesCategory` gives "Otros Gastos", `pagoHabitual` is "Revolut".

One case for each row, as `it.each`; "sent" is a pair with `used: true` unless it says new:

| Said                                       | Filed as                                   | In doubt                              |
| ------------------------------------------ | ------------------------------------------ | ------------------------------------- |
| "MERCADONA"                                | Mercadona, Comida > Supermercado, Revolut  | nothing                               |
| Repsol, sent Coche > Gasolina              | Repsol, Coche > Gasolina, Tarjeta          | nothing, though butane is the usual   |
| Repsol, sent Comida > Bocadillos           | Repsol, Comida > Bocadillos, Tarjeta       | `categoria`                           |
| "Bar Luna"                                 | Bar Luna, Otros Gastos > Bar Luna, Revolut | `comercio_nuevo`, `categoria`, `pago` |
| "Bar Luna", sent Ocio > Bares and Efectivo | Bar Luna, Ocio > Bares, Efectivo           | `comercio_nuevo`                      |
| "Carrefour Express"; "Amazon Prime"        | a new shop with that name                  | `comercio_nuevo`, `categoria`, `pago` |
| No shop, sent Coche > Parking and Efectivo | '', Coche > Parking, Efectivo              | nothing                               |
| No shop, sent Salud > Fisioterapia (new)   | '', Salud > Fisioterapia, Revolut          | `categoria`, `pago`                   |
| Only an amount                             | '', Otros Gastos > Otros, Revolut          | `categoria`, `pago`                   |
| Bazar                                      | the pair used most there                   | `categoria`                           |
| Mercadona, `accion` Ingreso                | Mercadona, Comida > Supermercado, Revolut  | `categoria`                           |
| Ferretería Sol                             | with Joyntlanda                            | `compartido`                          |
| Mercadona, sent Joyntlanda                 | with Joyntlanda                            | nothing                               |
| "24/7"                                     | 24/7, as usual there                       | nothing                               |
| "AMZN Mktp", linked by an image to Amazon  | Amazon                                     | nothing                               |
| "Repsol", linked by an image to Cepsa      | Repsol                                     | nothing                               |

- [ ] **Step 2: Write the failing duplicate and list tests**

```ts
const SPOKEN = { ...CANDIDATE, comercios: ['Mercadona'], maxDayDifference: 0 };
it('leaves the same coffee of yesterday alone when only the same day counts', () => {
  expect(matches(SPOKEN, entry({ fecha: '2026-09-25' }))).toBe(false);
  expect(matches(SPOKEN, entry())).toBe(true);
});
it('compares Qué when the purchase names no shop', () => {
  const parking = { ...SPOKEN, comercios: [], que: 'Parking', cantidad: 5 };
  expect(
    matches(
      parking,
      entry({ que: 'Parking', detalle2: 'Garaje Centro', cantidad: 5 }),
    ),
  ).toBe(true);
});
it('does not compare Qué when both name a shop', () => {
  expect(
    matches(
      { ...SPOKEN, comercios: ['Bar Luna'], que: 'Bares' },
      entry({ que: 'Bares', detalle2: 'Bar Sol Rojo' }),
    ),
  ).toBe(false);
});
it('gives more than 60 lines when it is asked to', () => {
  expect(
    buildPairList(seventyPairs, { pairs: 300, chars: Infinity }),
  ).toHaveLength(70);
  expect(buildPairList(seventyPairs)).toHaveLength(60);
});
```

- [ ] **Step 3: Run them, see them fail.** Run: `pnpm exec jest filing dedupe`
- [ ] **Step 4: Move, then implement, and run** `pnpm exec jest filing dedupe __tests__/api/v1/captures parse-receipt`. Expected: PASS, the existing cases unchanged.
- [ ] **Step 5: Commit** in two parts: `refactor(receipts): share how the shops of the ledger are grouped`, `feat(entries): file a shop that was said the way the owner files it`

---

### Task 5: Check a request

**Files:**

- Create: `lib/agent/schema.ts`, `lib/agent/request.ts`, `lib/entries/limits.ts`
- Modify: `lib/captures/decide.ts` (use the moved numbers and `storedInstant`), `lib/receipts/madrid-date.ts`
- Test: `__tests__/lib/agent-request.test.ts`, new cases in `__tests__/lib/madrid-date.test.ts`

**Interfaces:**

- Produces:

```ts
// lib/entries/limits.ts, moved from decide.ts with the same values
export const MAX_AGE_DAYS = 60;
export const LARGE_EUROS = 1000;
export const MAX_EUROS = 50_000;

// lib/receipts/madrid-date.ts, moved from decide.ts
/** The instant to store for a Madrid day and time: that time, or UTC midnight of the day when there is none or when it falls on the UTC day before. */
export function storedInstant(dia: string, hora: string | null): string;

// lib/agent/schema.ts, every object is a z.strictObject
export const saveRequestSchema; // the 12 fields of the spec, all optional, each with a description and an example
export const agentEntrySchema; // section 2 of the spec: id, importe (nullable), mi_parte (optional), comercio, hora, nota, dato (nullable), …
export type AgentEntry = z.infer<typeof agentEntrySchema>;

// lib/agent/request.ts
export interface SaveRequest {
  importe: number | null; comercio: string; categoria: string; pago: string;
  dia: string | null; hora: string | null; accion: 'Gasto' | 'Ingreso'; nota: string;
  etiquetas: string[]; dato: { valor: number; unidad: string } | null; quien: string; dudoso: boolean;
} // '' , null and [] mean "not sent"
export interface Refusal { field?: string; message: string; allowed?: string[] }
export type Checked<T> = { ok: true; value: T } | { ok: false; refusal: Refusal };
/** `${problem} No se ha guardado nada.${hint}`, the order of the spec's example. */
export function refuse(problem: string, rest?: { field?: string; hint?: string; allowed?: string[] }): { ok: false; refusal: Refusal };
export function parseSaveRequest(body: unknown, now: Date): Checked<SaveRequest>;
/** The day and time to store: today when no day was sent, now when that day is today and no time was sent. */
export function momentOf(request: SaveRequest, now: Date): { dia: string; hora: string | null };
```

The descriptions decide what an agent sends, so they are fixed here:

| Field       | Description in `saveRequestSchema`                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `importe`   | Euros, the whole payment, also on a shared account. Leave it out when it is not known. Never send 0 or a guess. An amount in another currency goes in `nota`, for example "1.200 JPY".                                   |
| `comercio`  | The name of the shop, as the person said it. Only a name, not "a bar". Look up a nickname first, in the notes that the person keeps for you.                                                                             |
| `categoria` | "Categoría > Qué", as the guide lists it under `categorias`. Send it when the person said what they bought or how to file it, not when they only named the shop. A new Qué is allowed under a name of `categorias_base`. |
| `pago`      | Payment method, as the guide lists it under `pagos`. Leave it out when the person did not say it.                                                                                                                        |
| `dia`       | The day in Madrid, such as 2026-12-25. Leave it out for today. For another day count from `hoy` in the guide, not from your own clock.                                                                                   |
| `hora`      | The time in Madrid, such as 18:30. Leave it out for a purchase that was just made.                                                                                                                                       |
| `accion`    | Gasto (money spent, the default) or Ingreso (money received, such as a refund).                                                                                                                                          |
| `nota`      | Something the person wants to keep and that has no field of its own.                                                                                                                                                     |
| `etiquetas` | Tags, as the guide lists them. A new one is allowed.                                                                                                                                                                     |
| `dato`      | A measured number with its unit, such as 45.2 L.                                                                                                                                                                         |
| `quien`     | Who paid, as the guide lists it under `personas`. Leave it out for the owner.                                                                                                                                            |
| `dudoso`    | true when you are not sure that you understood the person. The entry then waits for the owner.                                                                                                                           |

Decisions:

- Before the check: drop `null` and blank texts, also inside `etiquetas` and `dato`; drop the answer-only fields `id`, `por_revisar`, `motivos` and `mi_parte`; trim texts and make their spaces single.
- Only the first problem is answered: an unknown field first, then the order of the table. Problem texts: "No conozco el campo «cantidad»." with the hint "Usa estos: importe, comercio, …"; "Envía una petición por cada compra, no una lista."; "Falta la compra: envía al menos «importe», «comercio» o «categoria»." (field `importe`); "«importe» debe ser un número mayor que 0 y como mucho 50000, con dos decimales como máximo." with the hint "Si no lo sabes, no lo envíes."; "«comercio» debe ser un nombre, no solo un número, de 255 letras como mucho."; "«categoria» debe ser «Categoría > Qué»."; "«dia» debe ser una fecha como 2026-12-25."; "«hora» debe ser como 18:30."; "«accion» debe ser Gasto o Ingreso." (with `allowed`); "«etiquetas» debe ser una lista de 20 textos como mucho, de hasta 40 letras."; "«dato» debe tener «valor», un número, y «unidad», un texto de hasta 32 letras."; "«dudoso» debe ser true o false."; for `pago`, `quien` and `nota`: "«nota» debe ser un texto de 255 letras como mucho."
- A shop is a name when `usableComercio()` keeps it.

- [ ] **Step 1: Write the failing tests.** `NOW` is `2026-12-25T17:30:00Z`: a Friday, 18:30 in Madrid.

```ts
it('keeps what was sent and nothing else', () => {
  expect(parse({ importe: 3, comercio: ' Bar  Luna ', pago: 'Revolut' })).toEqual({
    ok: true, value: { ...NOTHING_SENT, importe: 3, comercio: 'Bar Luna', pago: 'Revolut' } });
});
it('takes an entry that was read and is sent back whole', () => { // Review Focus 3
  const read = { id: 'e-1', importe: 40, mi_parte: 20, comercio: null, categoria: 'Coche > Gasolina', hora: null,
    nota: '', etiquetas: [], dato: null, por_revisar: true, motivos: ['Fecha dudosa'], dia: '2026-12-24' };
  expect(parse(read)).toMatchObject({ ok: true, value: { importe: 40, comercio: '', hora: null, dato: null } });
});
it.each([ // Review Focus 2 and 4 are the first and the ninth
  [{ cantidad: 15, comercio: 'Repsol' }, 'cantidad'], [[{ importe: 3 }], undefined], [{ entries: [] }, undefined],
  [{ nota: 'pan' }, 'importe'], [{ importe: 0 }, 'importe'], [{ importe: 50_000.01 }, 'importe'], [{ importe: 3.333 }, 'importe'],
  [{ importe: '15' }, 'importe'], [{ importe: 3, comercio: '365' }, 'comercio'], [{ importe: 3, dia: '2026-02-30' }, 'dia'],
  [{ importe: 3, dia: '2026-12-26' }, 'dia'], [{ importe: 3, hora: '25:00' }, 'hora'], [{ importe: 3, accion: 'Inversión' }, 'accion'],
  [{ importe: 3, etiquetas: 'viaje' }, 'etiquetas'], [{ importe: 3, dato: { valor: 45.2 } }, 'dato'],
])('refuses %j and names the field', (body, field) => {
  expect(parse(body)).toMatchObject({ ok: false, refusal: { field, message: expect.stringContaining('No se ha guardado nada.') } });
});
it('refuses ten to twelve said just after midnight, until the day is sent', () => { // Review Focus 1
  const later = new Date('2026-12-25T23:05:00Z'); // 00:05 in Madrid, the 26th
  expect(parse({ importe: 20, hora: '23:50' }, later)).toEqual({ ok: false, refusal: { field: 'hora',
    message: 'Las 23:50 de hoy aún no han llegado. No se ha guardado nada. Si fue ayer, envía también «dia».' } });
  expect(parse({ importe: 20, hora: '23:50', dia: '2026-12-25' }, later).ok).toBe(true);
});
it('lets a clock run ten minutes ahead', …); // at 18:30, 18:40 passes and 18:41 does not
it('fills in the day and the time', () => {
  expect(momentOf(NOTHING_SENT, NOW)).toEqual({ dia: '2026-12-25', hora: '18:30' });
  expect(momentOf({ ...NOTHING_SENT, dia: '2026-12-24' }, NOW)).toEqual({ dia: '2026-12-24', hora: null });
});
it('stores the first hour of a day on that day', () => {
  expect(storedInstant('2026-12-25', '18:30')).toBe('2026-12-25T17:30:00.000Z');
  expect(storedInstant('2026-12-26', '00:10')).toBe('2026-12-26T00:00:00.000Z');
  expect(storedInstant('2026-12-25', null)).toBe('2026-12-25T00:00:00.000Z');
});
```

- [ ] **Step 2: Run them, see them fail.** Run: `pnpm exec jest agent-request madrid-date`
- [ ] **Step 3: Implement, and run** `pnpm exec jest agent-request madrid-date captures-decide`. Expected: PASS, the tests of `decideCapture` unchanged.
- [ ] **Step 4: Commit** in two parts: `refactor(receipts): share the limits and the stored time of a capture`, `feat(entries): check what an agent sends`

---

### Task 6: The owner's lists and the guide

**Files:**

- Create: `lib/agent/lists.ts`, `lib/agent/repo.ts`
- Modify: `lib/agent/schema.ts` (add `guideSchema`)
- Test: `__tests__/lib/agent-lists.test.ts`

**Interfaces:**

- Consumes: `buildPairList` with limits, `groupShops` (Task 4); `refuse`, `Checked` (Task 5); `listUsedPairs`, `listUsedComercios`, `listPaymentPlatforms`, `countPendingCaptures`, `listUserTags`, `matchPair`, `foldName`, `STANDARD_CATEGORIES`
- Produces:

```ts
// lib/agent/repo.ts
export async function listActiveCategories(userId: string): Promise<string[]>;
export async function listPeople(userId: string): Promise<string[]>; // `quien`, most used first

// lib/agent/lists.ts, all most used first, two spellings of one name only once
export interface OwnerLists {
  pairs: Pair[]; // the whole list of 24 months
  categories: string[]; // Categoría: the ones used in those months, then the other active ones
  payments: string[]; // never empty
  people: string[]; // always with "Yo"
}
export async function loadOwnerLists(
  userId: string,
  now: Date,
): Promise<OwnerLists>;
export function pickCategory(
  text: string,
  lists: OwnerLists,
): Checked<{ pair: Pair; used: boolean }>;
export function pickPayment(text: string, lists: OwnerLists): Checked<string>;
export function pickPerson(text: string, lists: OwnerLists): Checked<string>;
export async function loadGuide(userId: string, now: Date): Promise<Guide>; // Guide = z.infer<typeof guideSchema>
```

Decisions:

- `guideSchema`: `{ status: 'ok', message, hoy: { dia, dia_semana, hora }, categorias, categorias_base, pagos, comercios, etiquetas, personas, por_revisar }`. `categorias` are the lines that the field `categoria` takes. At most 300 lines, 200 shops and 100 tags. `message`: "Hoy es viernes, 2026-12-25, y son las 18:30 en Madrid."
- `pickCategory`: the whole line first (`matchPair`). Else split at each ">" from the left; the first left part that is one of the owner's Categorías wins. When the owner has a line with that Categoría and the right part as its Qué (`foldName`), it is that line, `used: true`: "coche>gasolina" has no spaces and is still known. Else the right part is a new Qué, `used: false`, 255 characters at most. A text that is not "Categoría > Qué" but is one side of some lines is refused with those lines. Anything else is refused with the Categorías.
- In a sentence a long list is cut after 8 names: "…, Salud y 4 más". `allowed` always holds all of them.

- [ ] **Step 1: Write the failing tests** with the lists `pairs` Comida > Supermercado, Coche > Gasolina, Coche > Parking; `categories` Comida, Coche, Salud; `payments` Efectivo, Revolut; `people` Yo, Marta.

```ts
it('gives a known line in the spelling of the owner', () => {
  expect(pickCategory('coche>gasolina', LISTS)).toEqual({ ok: true, value: { pair: { tipo: 'Coche', que: 'Gasolina' }, used: true } });
});
it('allows a new Qué under a Categoría of the owner', () => {
  expect(pickCategory('salud > Fisioterapia', LISTS)).toEqual({ ok: true, value: { pair: { tipo: 'Salud', que: 'Fisioterapia' }, used: false } });
});
it.each([
  ['Cosas > Varias', 'No conozco la categoría «Cosas». No se ha guardado nada. Usa una de estas, seguida de «> Qué»: Comida, Coche, Salud.', LISTS.categories],
  ['Coche', '«Coche» no es «Categoría > Qué». No se ha guardado nada. Usa una de estas: Coche > Gasolina, Coche > Parking.', ['Coche > Gasolina', 'Coche > Parking']],
  ['gasolina', '«gasolina» no es «Categoría > Qué». No se ha guardado nada. Usa una de estas: Coche > Gasolina.', ['Coche > Gasolina']],
])('refuses %j with what to send', (text, message, allowed) => {
  expect(pickCategory(text, LISTS)).toEqual({ ok: false, refusal: { field: 'categoria', message, allowed } });
});
it('refuses a payment method and a person that are not on the lists', () => {
  expect(pickPayment('cash', LISTS)).toEqual({ ok: false, refusal: { field: 'pago', allowed: ['Efectivo', 'Revolut'],
    message: 'No conozco la forma de pago «cash». No se ha guardado nada. Usa una de estas: Efectivo, Revolut.' } });
  expect(pickPerson('Ana', LISTS)).toMatchObject({ refusal: { field: 'quien', message: 'No conozco a «Ana». No se ha guardado nada. Usa uno de estos nombres: Yo, Marta.' } });
});
it('has lists for a new account', async () => { // every query answers with no rows
  expect(await loadOwnerLists('u-1', NOW)).toEqual({ pairs: [], categories: [...STANDARD_CATEGORIES], payments: ['Tarjeta', 'Efectivo'], people: ['Yo'] });
});
it('gives the guide: today in Madrid, names only, and how many wait', …);
// guideSchema.parse(guide) passes; hoy is { dia: '2026-12-25', dia_semana: 'viernes', hora: '18:30' };
// "Revolut" and "revolut" are one payment method; "24/7" is among the shops
```

- [ ] **Step 2: Run them, see them fail.** Run: `pnpm exec jest agent-lists`
- [ ] **Step 3: Implement, and run again.** Expected: PASS.
- [ ] **Step 4: Commit** `feat(entries): give an agent the lists of the owner`

---

### Task 7: Save

**Files:**

- Create: `lib/agent/checks.ts`, `lib/agent/entry.ts`, `lib/agent/messages.ts`, `lib/agent/save.ts`
- Modify: `lib/agent/repo.ts` (add `readStoredEntry`), `lib/agent/schema.ts` (add the answers)
- Test: `__tests__/lib/agent-checks.test.ts`, `__tests__/lib/agent-entry.test.ts`, `__tests__/lib/agent-save.test.ts`

**Interfaces:**

- Consumes: everything of Tasks 2, 4, 5 and 6; `withCaptureLock`, `insertEntry`, `isUniqueViolation`, `findSimilarReceiptEntry`, `ensureCategory`, `checkRateLimit`, `halfOf`, `shouldSplitTransaction`, `normalizeTags`
- Produces:

```ts
// lib/agent/repo.ts
export interface StoredEntry {
  /* id, fecha, tipo, accion, que, plataforma_pago, cantidad, detalle1, detalle2, quien, tags, dato_valor, dato_unidad, origen, as the driver gives them */
}
export async function readStoredEntry(
  by: { id: string } | { contentHash: string },
  userId: string,
  db?: Queryable,
): Promise<StoredEntry | null>;

// lib/agent/checks.ts
export interface EntryToCheck {
  importe: number; // the whole payment; 0 when it is not known
  dia: string;
  filing: SpokenFiling['review'];
  duplicado: boolean;
  dudoso: boolean;
}
/** Why the entry waits, in the order of the spec's table. [] when it is finished. */
export function waitingReasons(
  entry: EntryToCheck,
  today: string,
): ReviewReason[];

// lib/agent/entry.ts
export function toAgentEntry(stored: StoredEntry): AgentEntry;

// lib/agent/save.ts
export type SaveOutcome =
  | {
      status: 'saved' | 'needs_review';
      message: string;
      entry: AgentEntry;
      similar?: AgentEntry;
      reasons: ReviewReason[];
    }
  | { status: 'duplicate'; message: string; entry: AgentEntry }
  | { status: 'invalid'; message: string; field?: string; allowed?: string[] }
  | { status: 'rate_limited'; message: string; retryAfter: number };
export async function saveForAgent(input: {
  userId: string;
  keyId: string;
  body: unknown;
  idempotencyKey: string;
  now?: Date;
}): Promise<SaveOutcome>;
```

The order inside `saveForAgent`, one step after the other:

1. `parseSaveRequest`. A mistake: `invalid`.
2. With an `Idempotency-Key`: `content_hash` is the SHA-256 of `JSON.stringify([keyId, idempotencyKey, today in Madrid, request])`, with the request as it was sent, before anything is filled in. An entry with that hash: `duplicate`.
3. `loadOwnerLists`, then `pickCategory`, `pickPayment`, `pickPerson` for what was sent. Not on a list: `invalid`.
4. `fileSpoken`. Tags in the owner's spelling; the ones the owner does not have are new.
5. `checkRateLimit('agent-save:<keyId>')`, 100 in 24 hours: `rate_limited`. A refused or repeated request does not count.
6. `withCaptureLock`: look for the same purchase (`maxDayDifference: 0`, whole payment, `que`, the shop as said and as filed, no shop when none was named), read that entry whole, `waitingReasons`, `insertEntry` with `agentOrigen(reasons)`.
7. A unique violation: read the winner by its hash and answer `duplicate`.
8. `ensureCategory`, best effort.
9. Answer from the values that were stored. No query after the commit can turn a saved entry into "No se ha guardado nada."

Decisions:

- `cantidad` is `halfOf(importe)` when `shouldSplitTransaction(pago, nota, accion)`, else `importe`; 0 when there is none.
- `toAgentEntry`: `importe` is twice the stored amount on the shared account, in whole cents, and `null` for 0; `mi_parte` only there; `comercio` through `usableComercio`; `dia` is the Madrid day of the instant; `hora` is `null` at exactly UTC midnight, the app's sign for "no time"; `motivos` through `reviewLabel`; `categoria` is `pairLine`; a missing `quien` is "Yo".
- Messages: "Guardado: … (<Categoría> > <Qué>, <pago>)." and "Guardado para revisar (…): … (…). Revísalo en Registros > Capturas." New tags follow: " Etiqueta nueva: barbacoa." or " Etiquetas nuevas: barbacoa, verano." Repeated: "Este movimiento ya estaba guardado: … (…). No se ha añadido nada." Limit: "Límite diario alcanzado: un agente puede guardar 100 movimientos al día. No se ha guardado nada."

- [ ] **Step 1: Write the failing tests of the checks and of the entry**

```ts
const FINE = { importe: 12, dia: '2026-12-25', filing: [], duplicado: false, dudoso: false };
it.each([
  [{}, []], [{ importe: 0 }, ['falta_importe']], [{ filing: ['comercio_nuevo', 'categoria', 'pago'] }, ['comercio_nuevo', 'categoria', 'pago']],
  [{ filing: ['compartido'] }, ['compartido']], [{ duplicado: true }, ['duplicado']], [{ dia: '2026-10-26' }, []], [{ dia: '2026-10-25' }, ['fecha']],
  [{ importe: 1000 }, []], [{ importe: 1000.01 }, ['importe_alto']], [{ dudoso: true }, ['agente_dudoso']],
])('%j waits for %j', (change, reasons) => expect(waitingReasons({ ...FINE, ...change }, '2026-12-25')).toEqual(reasons));

it('gives the whole payment and the half of the owner', () => {
  expect(toAgentEntry({ ...STORED, plataforma_pago: 'Joyntlanda', cantidad: '6.255' })).toMatchObject({ importe: 12.51, mi_parte: 6.255 });
});
it('gives null, not 0, for an amount that is not known', …); // cantidad '0', origen 'agente_revisar:i' → importe null, motivos ['Falta el importe'], por_revisar true
it('gives the day and time in Madrid, and no time for a day without one', …); // …T17:30Z → 18:30; T00:00Z → null
it('matches its schema', () => expect(agentEntrySchema.parse(toAgentEntry(STORED))).toBeTruthy());
```

- [ ] **Step 2: Write the failing tests of the save.** Fake the ledger as in Task 4, plus Cepsa. `listUsedPairs` also has Comida > Bocadillos, Comida > Restaurantes and Coche > Parking. `NOW` is 18:30 on 2026-12-25. Each answer goes through `agentEntrySchema.parse`. The examples of the spec, as `it.each`, compare `status`, `message` and what `insertEntry` got:

| Sent                                                         | Stored                                         | Message                                                                                                                                                                               |
| ------------------------------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3, Mercadona, Revolut                                        | `agente`, `2026-12-25T17:30:00.000Z`, quien Yo | Guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut).                                                                                                                       |
| 15, Repsol, Coche > Gasolina                                 | `agente`                                       | Guardado: 15,00 € en Repsol (Coche > Gasolina, Tarjeta).                                                                                                                              |
| 8, Repsol, Comida > Bocadillos                               | `agente_revisar:t`                             | Guardado para revisar (comprueba la categoría): 8,00 € en Repsol (Comida > Bocadillos, Tarjeta). Revísalo en Registros > Capturas.                                                    |
| 12, Bar Luna                                                 | `agente_revisar:ntp`                           | Guardado para revisar (comercio nuevo, comprueba la categoría, comprueba la forma de pago): 12,00 € en Bar Luna (Otros Gastos > Bar Luna, Revolut). Revísalo en Registros > Capturas. |
| 5, Coche > Parking, Efectivo                                 | `agente`, no shop                              | Guardado: 5,00 € en Parking (Coche > Parking, Efectivo).                                                                                                                              |
| Mercadona, no amount                                         | `agente_revisar:i`, 0 €                        | Guardado para revisar (falta el importe): sin importe en Mercadona (Comida > Supermercado, Revolut). Revísalo en Registros > Capturas.                                                |
| 40, Mercadona, Joyntlanda                                    | `agente`, 20 €                                 | Guardado: 20,00 € (mitad de 40,00 €) en Mercadona (Comida > Supermercado, Joyntlanda).                                                                                                |
| Comida > Restaurantes, nota "1.200 JPY", Revolut             | `agente_revisar:i`, 0 €, the note              | starts with "Guardado para revisar (falta el importe): sin importe en Restaurantes"                                                                                                   |
| 3, Mercadona, Revolut, day 2026-12-24                        | `2026-12-24T00:00:00.000Z`                     | Guardado: 3,00 € en Mercadona, ayer (Comida > Supermercado, Revolut).                                                                                                                 |
| 3, Mercadona, tags "Viaje" (known as "viaje") and "barbacoa" | tags `viaje`, `barbacoa`                       | … Etiqueta nueva: barbacoa.                                                                                                                                                           |

```ts
it('stores a purchase said just after midnight on the new day', …); // now 2026-12-25T23:10Z → fecha '2026-12-26T00:00:00.000Z', dia '2026-12-26'
it('marks the same purchase of the same day and gives the other entry', …); // similar found → 'agente_revisar:d', answer.similar.id
it('asks for the same day only, for the whole payment', …); // candidate: maxDayDifference 0, cantidad 40 for the shared one
it('answers a repeated request with the first entry', …); // hash found → 'duplicate', no insert, no daily count
it('takes the same key as new the next day, for other content and for another agent', …); // four different content_hash
it('stores no hash without an Idempotency-Key', …);
it('answers with the winner when the same request arrives twice at once', …); // insertEntry rejects with code 23505
it('saves nothing over the daily limit, and does not count what was refused', …);
it('is saved although the category could not be added to the list', …); // ensureCategory rejects → still 'saved'
it('refuses a payment method that is not on the list and inserts nothing', …);
it('never teaches the app a name', …); // recordMerchantSeen not called, merchant_id undefined
```

- [ ] **Step 3: Run them, see them fail.** Run: `pnpm exec jest agent-`
- [ ] **Step 4: Implement, and run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(entries): save what an agent was told`

---

### Task 8: The addresses

**Files:**

- Create: `lib/agent/http.ts`, `app/api/v1/agent/guide/route.ts`, `app/api/v1/agent/entries/route.ts`, `app/api/v1/agent/[[...path]]/route.ts`
- Test: `__tests__/api/v1/agent.test.ts`

**Interfaces:**

- Consumes: `authenticateAgentRequest`, `sentKeys`, `isAgentKey` (Task 1); `loadGuide` (Task 6); `saveForAgent` (Task 7); `checkRateLimit`, `getRateLimitHeaders`
- Produces:

```ts
// lib/agent/http.ts
export interface AgentReply {
  status: number;
  body: { status: string; message: string } & Record<string, unknown>;
  headers?: Record<string, string>;
}
/** Key, 60 requests a minute (`agent:<keyId>`), then `run`. Every outcome is JSON, with `Cache-Control: no-store`. */
export async function answerAgent(
  request: Request,
  run: (auth: ApiAuthContext) => Promise<AgentReply>,
): Promise<Response>;
/** `not_found`: an unknown address, or a method that an address does not have. Needs no key. */
export async function unknownAddress(): Promise<Response>;
```

| `status`                | HTTP | `message`                                                                                                                     |
| ----------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------- |
| `ok`                    | 200  | the guide                                                                                                                     |
| `saved`, `needs_review` | 201  | from Task 7                                                                                                                   |
| `duplicate`             | 200  | from Task 7                                                                                                                   |
| `invalid`               | 422  | from Tasks 5 and 6. Broken JSON is a 400: "El texto recibido no es JSON. No se ha guardado nada."                             |
| `unauthorized`          | 401  | Falta la clave o ya no es válida. Crea una con «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.   |
| `wrong_key`             | 403  | Esta clave no es para un agente. Crea una con «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.    |
| `rate_limited`          | 429  | Demasiadas peticiones seguidas. Espera 12 s. No se ha guardado nada. (`retryAfter` in the body, `Retry-After` in the headers) |
| `not_found`             | 404  | Esta dirección no existe. Las que hay están en /api/v1/agent/openapi.json. No se ha guardado nada.                            |
| `error`                 | 500  | Error inesperado en FinanzApp. No se ha guardado nada; inténtalo de nuevo.                                                    |

Decisions:

- `wrong_key` when a key was sent and none of them is an agent key; no database query. No key at all, or an agent key that is unknown or revoked: `unauthorized`.
- Each route file exports `unknownAddress` under every method it does not have. Next alone answers those with an empty 405, and every answer must be JSON.
- The answer body never holds `reasons`, the codes: only `status`, `message`, `entry`, `similar`, `field`, `allowed`, `retryAfter`.
- The log line: `logger.info('[Agent] needs_review', { keyId, entryId, review })`.

- [ ] **Step 1: Write the failing tests** with the real `lib/api-auth`, `verifyApiKey` mocked, and `saveForAgent` and `loadGuide` mocked:

```ts
it.each([[{}, 401], [{ 'x-api-key': 'fa_1' }, 403], [{ 'x-api-key': 'fa_agent_revoked' }, 401], [{ authorization: 'Bearer fa_agent_1' }, 200]])(
  'the guide with %j answers %i', …);
it.each([['saved', 201], ['needs_review', 201], ['duplicate', 200], ['invalid', 422], ['rate_limited', 429]])('a save that is %s answers %i', …);
it('passes the Idempotency-Key on, and an empty text without one', …);
it('answers broken JSON with 400', …);
it('answers in JSON when the database is down', …); // verifyApiKey rejects; saveForAgent rejects → 500, status 'error'
it('stops an agent after 60 requests in a minute, and says for how long', …); // Retry-After
it('keeps shops and amounts out of the log', …); // JSON.stringify of every logger call has neither 'Mercadona' nor '43.2'
it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])('%s to an unknown address answers in JSON', …); // 404, no key needed
it.each([['guide', 'POST'], ['entries', 'GET'], ['entries', 'DELETE']])('%s has no %s and says so in JSON', …); // 404
```

- [ ] **Step 2: Run them, see them fail. Implement. Run** `pnpm exec jest __tests__/api/v1`. Expected: PASS.
- [ ] **Step 3: Commit** `feat(entries): open an address where agents save entries`

---

### Task 9: The description, and the docs

**Files:**

- Create: `lib/agent/openapi.ts`, `app/api/v1/agent/openapi.json/route.ts`, `docs/agent-api.md`
- Modify: `lib/agent/schema.ts` (the error answer), `README.md` (feature list and Docs list), `docs/public-entry-api.md` (which key opens what), `docs/screenshot-capture.md` (the state table, the new reasons, the counts, and "Por revisar" now also holds agent entries)
- Test: `__tests__/api/v1/agent-openapi.test.ts`

**Interfaces:**

- Produces: `export function describeAgentApi(origin: string): object`, OpenAPI 3.1.0. `GET` answers it without a key, with `servers: [{ url: origin }]` from the address of the request, `export const dynamic = 'force-dynamic'`.

Decisions:

- Operations `getGuide` and `saveEntry`, and nothing of step 2. Schemas come from `z.toJSONSchema(…)` without `$schema`. Security: the header `X-API-Key`, or `Authorization: Bearer`. `Idempotency-Key` is a header parameter: "Make up one name for each purchase, such as a UUID. Send the same one when you repeat a request because the line broke."
- The examples of `saveEntry`: "3 euros in Mercadona with Revolut", "15 euros on gas at Repsol", "5 for parking, cash", "1,200 yen for ramen".
- `info.description`, exactly:

```text
FinanzApp is a private expense diary. It only writes down purchases that have already happened. It never moves money, and it cannot pay, order or charge anything.

1. Call getGuide first. It changes nothing. It gives today's date in Madrid and the owner's own names for categories, payment methods, shops, tags and people.
2. When the person says that they spent or received money, call saveEntry once for each purchase. Send what the person said and leave out the rest: FinanzApp fills it in from earlier entries. Save also when something is missing, such as the amount.
3. Tell the person `message`. It is one sentence in Spanish; translate it when you speak another language.
4. `needs_review` means that the entry is saved and waits in the app for the owner. `motivos` says why.
5. `invalid` means that nothing was saved. Correct the field that it names and send the request again.
6. You cannot change or delete an entry here. When the person corrects something that is already saved, do not send the purchase again, because that makes a second entry. Ask them to correct it in FinanzApp, under Registros.
```

- `docs/agent-api.md`, in English: what it is; make a key; the text to copy for Muse; what waits, what is refused and the limits, for the owner; the example purchases with `curl` and `https://<your-deployment>`. It does not list the fields: the description does. The text for Muse, whose last line is only for a person who has such a page (the document says so):

```text
Make a custom connector for my expense diary, FinanzApp. Its description is at https://<your-deployment>/api/v1/agent/openapi.json.
It needs an API key in the header X-API-Key. Ask me for it in your private prompt, never in the chat.
First call getGuide, which changes nothing, and tell me how many payment methods you see.
Then save the connection as a skill called FinanzApp, and use it whenever I say that I spent or received money.
Before you save, read my Notion page "FinanzApp": it has my own words for shops and tags.
```

- [ ] **Step 1: Write the failing test: the description and the code agree**

```ts
it('describes every address and method that exists, and no other', async () => {
  // every route.ts under app/api/v1/agent, but [[...path]] and openapi.json itself: folder → its methods that are not `unknownAddress`
  expect(described).toEqual(exported);
});
it('has an answer in JSON for all five methods at every address', …); // every route.ts exports GET, POST, PUT, PATCH and DELETE
it('says first that it never moves money', () => {
  expect(doc.info.description.slice(0, 200)).toMatch(/only writes down purchases.*never moves money/s);
});
it('has examples that the code takes', () => {
  for (const example of examples) expect(parseSaveRequest(example, NOW).ok).toBe(true);
});
it('names every field of a request with a description', () => {
  expect(Object.keys(fields)).toEqual(Object.keys(saveRequestSchema.shape));
  for (const field of Object.values(fields)) expect(field.description).toBeTruthy();
});
it('describes every status the code answers with', …); // saveEntry: 200, 201, 400, 401, 403, 422, 429, 500; getGuide: 200, 401, 403, 429, 500
it('needs no key and holds nothing private', …); // no authorization header → 200; servers[0].url is the origin of the request
```

In `agent.test.ts` from Task 8, check each answer body against the schema that the description uses for that HTTP status. A field that is added to the code but not to the schema then fails, because every object is strict.

- [ ] **Step 2: Run it, see it fail. Implement. Run** `pnpm exec jest __tests__/api/v1`. Expected: PASS.
- [ ] **Step 3: Write the docs.** `docs/screenshot-capture.md`: the state table gets `agente` and `agente_revisar:<codes>`, and the reason table the three new letters.
- [ ] **Step 4: Commit** in two parts: `feat(entries): describe the address for agents`, `docs(entries): explain how to connect an agent`

---

### Task 10: Against a real database

**Files:**

- Create: `__tests__/integration/agent-db.test.ts`, opt-in with `AGENT_DB_TEST=1`, with the guards, the random user and the clean-up of `captures-db.test.ts`. Only `readPaymentImage` is replaced. It starts with `jest.setTimeout(20_000)`: a busy machine needs more than the usual 5 seconds.

- [ ] **Step 1: Write the tests.** They pass at once when Tasks 2 to 7 are right; a failure is a finding to fix in the owning file.

```ts
it('files by the history of the shop, and leaves no merchant row', …); // 3 at Mercadona → origen 'agente'; COUNT(*) FROM merchants is 0
it('saves the same request once, one after the other and both at once', …); // 1 row, statuses ['duplicate', 'saved'] in any order
it('marks the second of a spoken entry and its screenshot sent together', …); // 2 rows, exactly one with 'duplicado'
it('does not learn from entries that wait, of either kind', …); // Bar Luna waits: the next one is again 'comercio_nuevo'
it('keeps the source when the owner confirms, and then knows the shop', …); // promoteCapture → 'agente'; the next Bar Luna is finished
it('lists what waits and what is finished of both kinds', …); // listCaptures, countPendingCaptures
it('leaves a waiting entry of 0 € out of the counts, and does not confirm it', …);
it('still knows Repsol after an entry was corrected to Cepsa', …); // updateEntryById; "Repsol" → Repsol, no doubt about the shop
it('works for a new account', …); // loadGuide and a save with only an amount
```

- [ ] **Step 2: Run** `AGENT_DB_TEST=1 LOCAL_NEON_PROXY_PORT=… POSTGRES_URL=… POSTGRES_URL_NON_POOLING=… pnpm exec jest __tests__/integration/agent-db.test.ts`, and nothing else at the same time: a busy machine makes these tests run over their time. Expected: PASS. Then the same for `captures-db.test.ts` with `CAPTURES_DB_TEST=1`.
- [ ] **Step 3: Commit** `test(entries): save as an agent against a real database`

---

### Task 11: In the browser, and as an agent

**Files:**

- Create: `e2e/agent-entries.spec.ts`, with `signInAsTestUser` and the clean-up of `e2e/captures.spec.ts` (the entry and the key)

- [ ] **Step 1: Write the browser test,** 390 pixels wide:

```ts
test('an agent key made with the keyboard saves an entry, and the owner confirms it', async ({
  page,
}) => {
  // /user: focus the name, type "Agente E2E", Tab, Tab, Space on the box, Shift+Tab, Enter
  // read the key (/^fa_agent_[0-9a-f]{64}$/) and the address; nothing overflows sideways
  // GET /api/v1/agent/guide with the key: 200; the same key at POST /api/v1/entries: 403
  // POST /api/v1/agent/entries { importe: 12, comercio: shop }: 201, status 'needs_review'
  // /records/captures: the row under "Por revisar" has "Comercio nuevo" and "Desde un agente"
  // "Confirmar": the row moves to "Recientes"; in the database origen is 'agente'
});
```

- [ ] **Step 2: Run it as CI does,** against the production build: `pnpm build` with `VERCEL_ENV=preview`, then Playwright with `CI=1` for Chromium and Firefox. WebKit cannot click on this Mac; CI runs it.
- [ ] **Step 3: Commit** `test(entries): make a key, save and confirm in the browser`
- [ ] **Step 4: Be the agent.** In the local app, make an agent key and send the example purchases of the spec with `curl`, reading only the description. Look at Registros > Capturas on a phone and on a computer, with the keys only. Compare each entry with the spec's table.

---

## Done

- [ ] `pnpm check`, `pnpm test`, `pnpm knip` and `pnpm build` pass; `git diff origin/main -- __tests__/api/v1/entries.test.ts __tests__/api/v1/captures.test.ts` is empty.
- [ ] The database tests of Task 10 and the browser tests pass.
- [ ] `git diff origin/main -- db package.json pnpm-lock.yaml AGENTS.md` is empty.
- [ ] No real shop habit, name, key or address in the diff.

**After the merge,** which only the owner can start: from a server, `curl https://<your-deployment>/api/v1/agent/openapi.json` answers with the description (bot protection could stop it). Then the owner makes a key in Perfil and gives Muse the text of `docs/agent-api.md`.
