# CI pipeline: skip what a change cannot break, test what ships

## Why

Every pull request and every push to `main` ran the full pipeline, whatever
changed. A documentation-only pull request took 17 minutes, most of it waiting
for the one shared e2e database. The browser tests ran against the dev server,
not the build that is deployed, and a failed run left no report behind.

Safety comes before speed: a check is skipped only when the change provably
cannot affect it, and anything uncertain runs everything.

## Goals

- A documentation-only change runs in about a minute.
- The browser tests exercise the production build.
- Runs from different branches never wait for or affect each other.
- A failed or flaky browser run can be debugged from its report.

## Non-goals

- Dropping the run on `main`. It stays as a second check after every merge.
- Parallel Playwright workers. Every spec signs in as the same user and
  several count or delete that user's rows, so one worker stays.
- Skipping CodeQL for documentation. Its required "CodeQL" check is only
  reported when an analysis is uploaded.

## Constraint

`e2e-tests` is a required status check on `main`. A workflow that does not
start (`paths-ignore`) leaves it pending and blocks the merge, and a skipped
job counts as passing. The job therefore always runs, and the skip happens at
step level, after the guard that requires the quality job to have succeeded.

## Approaches considered

1. **`paths-ignore` on the workflow.** Simplest, but blocks every
   documentation pull request on the required check. Rejected.
2. **A third-party path filter action.** Works, but adds a dependency with
   repository access for a twenty-line decision. Rejected.
3. **A small script in the repository, tested like the other CI scripts.**
   Chosen: `scripts/ci/change-scope.mjs` lists the changed files and answers
   `code=false` only when every one of them is documentation.

## Design

- **Change scope.** A step in `quality` compares the pull request's base and
  head. It does not run on pushes to `main`, which always run every check. Documentation is `*.md`, `docs/**` and
  `LICENSE`. Any git error, unknown base or empty list answers `code=true`.
  Steps test for `!= 'false'`, so a missing answer also runs everything.
- **Documentation-only run.** Secret scan, commitlint, formatting and the
  audit still run. `test:ci`, depcruise, knip, typecheck, lint, unit tests,
  the build and the browser tests are skipped.
- **Database.** The e2e job starts the `db` and `neon-proxy` containers from
  `docker-compose.yml`, migrates and seeds. No secrets, no shared state, no
  `e2e-db` queue. The `ci-reset` command, which existed only to wipe the shared
  database, is removed.
- **Production build.** The e2e job builds the app and Playwright starts
  `pnpm start` on CI. The job sets `VERCEL_ENV=preview`: the password sign-in
  the tests use is disabled in production builds except on previews.
- **Reports.** CI uses the `github` and `html` reporters, takes a screenshot on
  failure, and uploads `playwright-report/` and `test-results/` for 7 days.
- **Browser cache.** Browsers are cached by Playwright version; a cache hit
  installs only the system libraries.

## Left for later

- The `CI_POSTGRES_URL` and `CI_POSTGRES_URL_NON_POOLING` secrets (Actions and
  Dependabot) and the hosted CI database are no longer used and can be deleted
  once this has run on `main`.
