# AGENTS

Read this before you change anything. It says what FinanzApp is, what must not
break, where things are in the code, and how a change reaches `main`.

## What FinanzApp is

FinanzApp is a personal finance app for one person: its owner. There are no
other users, no team and no public demo. The owner logs income, expenses and
investments, tracks cash and crypto, and sees where the money goes. The
interface is in Spanish.

[README.md](README.md) lists what it does. `main` runs in production on Vercel,
with the owner's real data.

## What matters

1. **Correct numbers and safe data.** Calculations, ledger data and the schema
   must not break silently.
2. **Nothing private in the repository.** It is public. Tests, examples, pictures
   and commits use invented entries. Never commit a key, a connection string, a
   bank screenshot, a real entry or the address of the app.
3. **Only the owner signs in.** The environment variable `ALLOWED_USERS` lists who
   may sign in. Every change must keep that limit.
4. **Fast entry.** The quick-add window is the main way to add an entry. It has
   sensible defaults and works well on a phone.
5. **Easy to change.** One person maintains this app. Write small, simple code,
   not a general solution. Between two ways that both work, take the one that is
   easier to use every day and easier to change.
6. **No extra cost.** Stay on free tiers where possible: Neon, the AI models and
   the CoinGecko demo key.

## Where things are

| On screen         | Address                          | Code                                                                                                                    |
| ----------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Inicio            | `/dashboard`                     | `components/dashboard.tsx`                                                                                              |
| Nuevo registro    | a window on every page           | `components/quick-add/`                                                                                                 |
| Registros         | `/records`, `/new`, `/edit/[id]` | `components/finance-table.tsx`, `components/finance-form.tsx`, `components/records/`, `lib/entries/`, `app/api/export/` |
| Capturas          | `/records/captures`              | `components/captures/`, `lib/captures/`                                                                                 |
| Análisis          | `/analytics`, `/analytics/tipo`  | `components/analytics/`, `hooks/use-analytics-data.ts`                                                                  |
| Recurrentes       | `/recurring`, `/recurring/all`   | `components/recurring/`, `lib/recurring/`                                                                               |
| Caja débil        | `/cash`                          | `components/safebox/`, `lib/safebox/`                                                                                   |
| Cripto            | `/investment/crypto`             | `components/crypto/`, `lib/crypto/`                                                                                     |
| Perfil            | `/user`                          | `components/api-key-manager.tsx`, `lib/api-keys.ts`                                                                     |
| Novedades         | `/whats-new`                     | `config/whats-new.ts`, `components/whats-new.tsx`                                                                       |
| Asistente         | a panel on every page            | `components/ai/ChatWidget.tsx`, `lib/ai/`, `app/api/ai/`                                                                |
| Atajos de teclado | a window on every page (`?`)     | `components/shortcuts/`                                                                                                 |

Three folders have no screen of their own:

- `lib/filing/` picks the category and the payment method for a receipt photo, a
  bank screenshot or an agent's entry. It looks at the owner's earlier entries at
  the same shop.
- `app/api/v1/` is the API. It takes bank screenshots from the iPhone, entries
  from other tools and entries from a personal agent.
- `lib/agent/` checks and saves what a personal agent sends.

Before you change one of these parts, read its document:

- [docs/entry-fields.md](docs/entry-fields.md): what each field of an entry means.
- [docs/recurring-payments.md](docs/recurring-payments.md): when a payment of
  Recurrentes comes, which entry belongs to it, and what its save checks.
- [docs/screenshot-capture.md](docs/screenshot-capture.md): how a bank screenshot
  becomes an entry, and how the app picks its category and payment method.
- [docs/agent-api.md](docs/agent-api.md): how a personal agent saves an entry.
- [docs/public-entry-api.md](docs/public-entry-api.md): how another tool adds an
  entry.
- [docs/database-changes.md](docs/database-changes.md): how to add, change or remove
  a table or a column, and how that reaches production.
- [docs/local-database.md](docs/local-database.md): the local database.
- [docs/development.md](docs/development.md): folders, scripts, tests, CI and
  deployment.
- [The design of the keyboard shortcuts](docs/superpowers/specs/2026-12-24-keyboard-shortcuts-design.md):
  every key, and the rules that all of them follow. The other
  [designs](docs/superpowers/specs/) say why the recent features work the way they
  do.

[TODOS.md](TODOS.md) lists small work that is still open.

## Traps

- Use pnpm, never npm or npx.
- Keep `.env.local` pointed at the local database. Never put the address of the
  production database in it.
- `next dev` adds a block about Next.js to the end of this file. Leave it out of
  your commit.
- Only `lib/entries/repo.ts` writes entries. Each write there asks who did it, and
  stores a line in `entry_changes` in the same statement. A test fails when
  another file writes entries, or when such a line is missing.
- A migration never takes away what the live version still needs: it runs before the
  new version goes live. See [docs/database-changes.md](docs/database-changes.md#one-pull-request-or-two).
- **An agent never approves a database change for the owner,** also not when it is
  signed in as the owner. After the merge it gives the link of the run and waits.

---

## Release Versioning

Every push to `main` triggers `.github/workflows/release.yml`, which runs
semantic-release. The version bump is derived **exclusively from commit
messages**, so the commit convention below is what determines the release tag.

### The git tag is the source of truth

There is no version to bump by hand and no version file in the repo. The
`version` field in `package.json` is a fixed `0.0.0-development` placeholder;
leave it alone. semantic-release pushes a `vX.Y.Z` tag and publishes the release
notes as a GitHub Release. It commits nothing back to `main`, because the
ruleset on `main` only accepts changes through a pull request. If you find
yourself wanting to bump a version, you want a commit message instead.

### What produces a release

| Commit type                                                 | Bump  | Tag created |
| ----------------------------------------------------------- | ----- | ----------- |
| `BREAKING CHANGE:` in the body                              | major | yes         |
| `feat(scope):`                                              | minor | yes         |
| `fix(scope):`                                               | patch | yes         |
| `perf(scope):`                                              | patch | yes         |
| `revert(scope):`                                            | patch | yes         |
| `docs`, `test`, `chore`, `refactor`, `style`, `build`, `ci` | none  | no          |

This filtering is deliberate: the tag stream is meant to be a readable log of
meaningful changes, not one tag per merge. A branch made entirely of `refactor`
and `test` commits deploys without cutting a tag, and that is expected.

### Version numbers are chosen by commit type, not by you

This is the part worth internalising. Do not try to engineer a version number.
Ask "what kind of change is this?" and let the type answer:

- Adding a capability the user did not have before → `feat` → minor.
- Restoring correct behaviour that already existed → `fix` → patch.
- A change that invalidates existing data, APIs, or workflows → `BREAKING CHANGE`
  footer → major.
- Everything else → one of the silent types above.

Reach for `BREAKING CHANGE` only when something that used to work stops
working the way users rely on it. In this codebase that means:

- a ledger schema change, a removed API field, or a changed calculation;
- a change to how users get around and operate the app: navigation replaced,
  a default they relied on changed (such as the theme no longer following the
  system), or a route now landing somewhere else.

The size of the diff is not the test. Restyling, renaming a component, or
rebuilding a page that still works the same way is a `feat` or `refactor`, no
matter how large. PR #122 is the reference case: its many restyle commits are
plain `feat`, and only `feat(shell)`, which replaced the navbar, made the app
dark-only and sent `/` to the dashboard, carries the `BREAKING CHANGE` footer
that makes it a major release.

### Every release needs an entry in Novedades

The page Novedades (`/whats-new`) tells the owner what each release brought. A
branch that makes a release therefore adds one entry at the top of
`config/whats-new.ts`. CI stops the pull request without it. Try it with
`node scripts/ci/whats-new.mjs origin/main HEAD`.

- Write plain Spanish for a person who has never seen the code. Say what they see
  or can do now, not how it works.
- Write one to five short lines, under `added`, `improved` or `fixed`. When
  nothing changes on screen, write one line that ends with "En pantalla no cambia
  nada."
- Give `href` when the release is about one screen.
- `date` is the day of the merge. Correct it when the merge comes on a later day.
- Name no agent, no real amount and not the address of the app. The repository is
  public.
- On a conflict with another branch, keep both entries.

## Conventional Commit Convention

Format, enforced by `commitlint.config.mjs` via the `.githooks/commit-msg` hook:

```
<type>(<scope>): <subject in the imperative mood>

<optional body>

<optional footer: BREAKING CHANGE: ...>
```

Rules the hook will reject:

- The type must be one of: `feat`, `fix`, `perf`, `refactor`, `docs`, `style`,
  `test`, `build`, `ci`, `chore`, `revert`.
- **A scope is mandatory.** The scope is the subsystem, and it is what readers
  scan in the release notes.
- No trailing period on the subject.
- Subject and header must fit in 100 characters.

### Scopes in use

`auth`, `entries`, `ledger`, `categories`, `merchants`, `records`, `recurring`,
`analytics`, `dashboard`, `crypto`, `settings`, `ui`, `shell`, `ai`,
`quick-add`, `receipts`, `db`, `deps`, `ci`, `docs`, `plan`.

### Examples

```
feat(ledger): implement double-entry balancing logic
fix(auth): send signed-out visits to the sign-in page
refactor(ui): drop unused UI primitives and Radix dependencies
test(receipts): cover the receipt flow end to end
docs(plan): record the finance-form calendar-day slip as a follow-up
fix(deps): bump next to 16.3.6 for the next/og RCE advisory
```

A dependency bump is `chore(deps)` unless it fixes something users would hit,
such as a security advisory; then it is `fix(deps)` so it cuts a patch.

A breaking change carries the marker in the **body**, not the subject:

```
feat(ledger): switch to integer cents for all amounts

All ledger amounts are now stored as integer cents rather than floats...

BREAKING CHANGE: the `amount` column is now bigint and no longer accepts
decimals. Existing rows have been migrated by rounding to the nearest cent.
```

---

## Agent Workflow: Git Merging & Pull Request Protocol

When a feature, fix, or chore is complete and ready to be integrated into the `main` branch, you must follow this exact workflow to maintain a professional, linear Git history.

### 1. Verify Build Status

- Ensure the automated CI/CD pipeline checks are passing on your feature branch.
- Do not attempt to merge code if there are failing tests or linting errors.

### 2. Create the Pull Request

- Open a Pull Request from your feature branch into `main`.
- Fill out the `.github/PULL_REQUEST_TEMPLATE.md` thoroughly, ensuring the "Financial & Data Integrity Impacts" section is accurate.
- Title the PR using the Conventional Commits standard (e.g., `feat(ledger): implement double-entry balancing logic`).

### 3. Every Commit on the Branch Must Be Conventional

This is the rule that makes the release tag correct, so it applies to the
individual commits on your branch — not just the PR title.

- Each commit must pass `commitlint` (`.githooks/commit-msg`, wired up by
  `core.hooksPath`). If a commit was rejected, fix the message rather than
  bypassing with `--no-verify`.
- Write one logical change per commit, and give each one its own accurate type.
  A branch that implements a feature and fixes a bug in passing needs both a
  `feat` and a `fix` commit, not one commit with a mixed type.
- Put a `BREAKING CHANGE:` footer in the body of the commit that actually
  breaks things, not in a separate marker commit.

### 4. Merge with Rebase — Never Squash

- Use the **Rebase and merge** strategy. Do **not** use Squash and Merge.
  Merge commits are not an option: the ruleset on `main` requires linear
  history, and the repository has merge commits disabled.
- Squash collapses a branch's commits into one, which discards every individual
  type and leaves only the PR title. That loses information semantic-release
  needs in order to pick the right bump, and it makes `git log` on `main` useless
  for reconstructing why a version was cut.
- Rebase and merge replays each branch commit onto `main` unchanged in message,
  so every conventional commit reaches `main`'s history. That history is the
  input to the next release calculation.

#### Command Execution (GitHub CLI)

```bash
# Correct: preserves the branch's conventional commits in main's history.
gh pr merge --rebase --delete-branch

# Never: gh pr merge --squash --delete-branch
```

If a pull request has already been squash-merged by mistake, do not rewrite
published history. The squash commit carries the PR title, so the release is
still cut from that title's type; check that it is the type you wanted.

### 5. Confirm the Release

- After the merge lands, watch the **Release** workflow run on `main`. It should
  cut a tag if the branch contained `feat`, `fix`, or `perf` commits.
- If no tag appears and you expected one, the cause is almost always a branch
  whose commits were all silent types, or a squash merge. Check
  `git log --oneline <last-tag>..main` to see what types actually landed.

---

For any questions or issues, please contact the project maintainers.
