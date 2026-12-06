# Initial Project Context

## Purpose

FinanzApp is a personal finance app for one person: its owner. There are no
other users, no team, no launch plan and no community. It exists to fit the
owner's own daily money habits: logging income, expenses and investments
quickly, tracking cash in the safebox and crypto holdings, and understanding
spending through analytics. The interface is in Spanish.

What it does today is listed in [README.md](README.md#what-it-does-today).

## Stack

- Next.js 16 with the App Router, React 19, TypeScript
- Tailwind CSS 4 and Radix UI primitives; Recharts and Chart.js for charts
- PostgreSQL on Neon, accessed through `@vercel/postgres`; schema and
  migrations in `db/`
- NextAuth.js 4: GitHub OAuth, plus a development Credentials provider for
  local work and Vercel Preview
- Vercel AI SDK with Groq, OpenRouter or Opencode models (`AI_PROVIDER`)
- Upstash Redis for rate limiting, with an in-memory fallback
- Jest for unit tests, Playwright for end-to-end tests
- pnpm only; never npm or npx

## Deployment

Vercel. `main` is production. Pull requests get private Vercel Preview
deployments, which are the owner's test environment; they are not public.
There is no public demo.

## Priorities

- Fit the owner's daily use: fast entry (the quick-add sheet is the primary
  way to add an entry), sensible defaults, mobile-friendly.
- Easy to customise: simple code that the owner, or an agent, can change
  without ceremony.
- Correct numbers and safe data. Calculations, ledger data and the schema must
  not break silently.
- Keep secrets out of the repo; sign-in is limited to `ALLOWED_USERS`.

## Constraints

- One maintainer. Prefer small, low-maintenance solutions over general ones.
- Free tiers where possible (Neon, Groq or OpenRouter free models, CoinGecko
  demo key, Upstash).
- Every change goes through a feature branch and a pull request with
  conventional commits; see [AGENTS.md](AGENTS.md).
- Dependency direction is enforced by `.dependency-cruiser.js`.
