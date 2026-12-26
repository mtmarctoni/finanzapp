import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

function workflow(name) {
  return parse(
    readFileSync(
      new URL(`../../.github/workflows/${name}.yml`, import.meta.url),
      'utf8',
    ),
  );
}

const ci = workflow('ci');

test('quality shares one install while retaining all validation and build commands', () => {
  assert.deepEqual(Object.keys(ci.jobs).toSorted(), ['e2e-tests', 'quality']);
  const steps = ci.jobs.quality.steps;
  const commands = steps.map((step) => step.run).filter(Boolean);
  assert.equal(
    commands.filter((command) => command === 'pnpm install --frozen-lockfile')
      .length,
    1,
  );
  for (const command of [
    'pnpm format:check',
    'pnpm lint',
    'pnpm tsc --noEmit',
    'pnpm depcruise',
    'pnpm knip',
    'pnpm audit --audit-level=high',
    'pnpm test',
    'pnpm test:ci',
    'pnpm build',
  ]) {
    assert.ok(commands.includes(command), `Missing check: ${command}`);
  }
  assert.ok(steps.every((step) => !step['continue-on-error']));
  assert.equal(
    steps.find((step) => step.uses?.startsWith('trufflesecurity/trufflehog@'))
      ?.with.extra_args,
    '--only-verified',
  );
});

const CODE_CHANGED = "steps.scope.outputs.code != 'false'";

test('a documentation-only change skips the code checks and nothing else', () => {
  const quality = ci.jobs.quality;
  const steps = quality.steps;
  const scope = steps.find((step) => step.id === 'scope');
  assert.equal(
    scope.run,
    'node scripts/ci/change-scope.mjs "$BASE_SHA" "$HEAD_SHA"',
  );
  // Only pull requests are scoped. A push to main leaves the output empty,
  // which runs every check.
  assert.equal(scope.if, "github.event_name == 'pull_request'");
  assert.equal(scope.env.BASE_SHA, '${{ github.event.pull_request.base.sha }}');
  assert.equal(scope.env.HEAD_SHA, '${{ github.event.pull_request.head.sha }}');
  assert.equal(quality.outputs.code, '${{ steps.scope.outputs.code }}');

  // Exact match first: 'pnpm test' must not find the 'pnpm test:ci' step.
  const condition = (command) =>
    (
      steps.find((step) => step.run === command) ??
      steps.find((step) => step.run?.startsWith(command))
    ).if;
  // Skipped only on an explicit 'false', so a missing answer runs them.
  for (const command of [
    'pnpm test:ci',
    'pnpm depcruise',
    'pnpm knip',
    'pnpm tsc --noEmit',
    'pnpm lint',
    'pnpm test',
    'pnpm build',
  ]) {
    assert.equal(condition(command), CODE_CHANGED, command);
  }
  // These apply to documentation too and never depend on the scope.
  for (const command of [
    'pnpm install --frozen-lockfile',
    'pnpm format:check',
    'pnpm audit --audit-level=high',
  ]) {
    assert.equal(condition(command), undefined, command);
  }
  assert.ok(!condition('pnpm exec commitlint').includes('scope'));
  assert.equal(
    steps.find((step) => step.uses?.startsWith('trufflesecurity/trufflehog@'))
      .if,
    undefined,
  );
});

test('human PR commitlint keeps the full commit range without running on bots or pushes', () => {
  assert.ok(ci.jobs.quality, 'Checks must share the quality job');
  const steps = ci.jobs.quality.steps;
  const checkout = steps.find((step) =>
    step.uses?.startsWith('actions/checkout@'),
  );
  assert.equal(checkout.with['fetch-depth'], 0);
  const commitlint = steps.find((step) =>
    step.run?.includes('pnpm exec commitlint'),
  );
  assert.equal(
    commitlint.if,
    "github.event_name == 'pull_request' && github.actor != 'dependabot[bot]'",
  );
  assert.ok(commitlint.run.includes('--from "$BASE_SHA"'));
  assert.ok(commitlint.run.includes('--to "$HEAD_SHA"'));
  assert.equal(
    commitlint.env.BASE_SHA,
    '${{ github.event.pull_request.base.sha }}',
  );
  assert.equal(
    commitlint.env.HEAD_SHA,
    '${{ github.event.pull_request.head.sha }}',
  );
});

test('required E2E check evaluates failed prerequisites instead of being silently skipped', () => {
  const e2e = ci.jobs['e2e-tests'];
  assert.equal(e2e.needs, 'quality');
  assert.equal(e2e.if, '${{ !cancelled() }}');
  const guard = e2e.steps[0];
  assert.equal(
    typeof guard.run,
    'string',
    'Prerequisites must be checked before checkout',
  );
  assert.equal(guard.env.QUALITY_RESULT, '${{ needs.quality.result }}');
  for (const result of ['success', 'failure', 'skipped', 'cancelled', '']) {
    const execution = spawnSync('bash', ['-e', '-c', guard.run], {
      encoding: 'utf8',
      env: { ...process.env, QUALITY_RESULT: result },
    });
    assert.equal(execution.status, result === 'success' ? 0 : 1, result);
  }
});

test('required E2E check stays a real job when only documentation changed', () => {
  const e2e = ci.jobs['e2e-tests'];
  const skip = "needs.quality.outputs.code == 'false'";
  const run = "needs.quality.outputs.code != 'false'";
  // The prerequisite guard comes first and is never conditional.
  assert.equal(e2e.steps[0].if, undefined);
  assert.equal(e2e.steps[1].if, skip);
  // Every later step runs unless the scope is an explicit 'false'.
  for (const step of e2e.steps.slice(2)) {
    assert.ok(
      String(step.if).includes(run),
      `Unconditional step: ${step.name ?? step.uses}`,
    );
  }
});

test('E2E builds its own local database and reads no secrets', () => {
  const e2e = ci.jobs['e2e-tests'];
  // Runs no longer share a database, so nothing queues them.
  assert.equal(e2e.concurrency, undefined);
  assert.deepEqual(e2e.permissions, { contents: 'read' });
  for (const variable of ['POSTGRES_URL', 'POSTGRES_URL_NON_POOLING']) {
    assert.match(e2e.env[variable], /^postgres:\/\/[^@]+@localhost:5432\//);
  }
  // No secret reaches the job, so Dependabot runs work and a compromised
  // container image has nothing to take.
  assert.ok(!JSON.stringify(e2e).includes('secrets.'));
  const checkout = e2e.steps.find((step) =>
    step.uses?.startsWith('actions/checkout@'),
  );
  assert.equal(checkout.with['persist-credentials'], false);
  // The proxy is a community image; a tag could be repointed under us.
  const compose = parse(
    readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8'),
  );
  assert.match(compose.services['neon-proxy'].image, /@sha256:[0-9a-f]{64}$/);
});

test('E2E tries new migrations on old rows, and tests a fresh database', () => {
  const e2e = ci.jobs['e2e-tests'];
  const commands = e2e.steps.map((step) => step.run).filter(Boolean);
  const wanted = [
    'pnpm db:start',
    'scripts/ci/try-new-files.sh HEAD^1',
    'pnpm test:change',
    'pnpm db:migrate',
    'pnpm reset:test',
    'pnpm test:db',
    'pnpm build',
  ];
  assert.deepEqual(
    commands.filter((command) => wanted.includes(command)),
    wanted,
  );
  // It compares two versions, so it needs the history, and only a pull request
  // has two.
  const checkout = e2e.steps.find((step) =>
    step.uses?.startsWith('actions/checkout@'),
  );
  assert.equal(checkout.with['fetch-depth'], 0);
  const attempt = e2e.steps.find((step) => step.run === wanted[1]);
  assert.match(attempt.if, /github\.event_name == 'pull_request'$/);
});

test('E2E retains all browsers and tests the production build', () => {
  const e2e = ci.jobs['e2e-tests'];
  const steps = e2e.steps;
  const commands = steps.map((step) => step.run).filter(Boolean);
  // A cache miss installs browsers and system libraries; a hit only the latter.
  const install = steps.find(
    (step) =>
      step.run ===
      'pnpm exec playwright install --with-deps chromium firefox webkit',
  );
  assert.ok(install.if.includes("steps.browsers.outputs.cache-hit != 'true'"));
  const deps = steps.find(
    (step) =>
      step.run === 'pnpm exec playwright install-deps chromium firefox webkit',
  );
  assert.ok(deps.if.includes("steps.browsers.outputs.cache-hit == 'true'"));
  const cache = steps.find((step) => step.id === 'browsers');
  assert.ok(cache.uses.startsWith('actions/cache@'));
  assert.ok(cache.with.key.includes('steps.playwright.outputs.version'));

  // Built in this job, after the database is ready and before the tests.
  assert.ok(
    commands.indexOf('pnpm reset:test') < commands.indexOf('pnpm build'),
  );
  assert.ok(commands.indexOf('pnpm build') < commands.indexOf('pnpm test:e2e'));
  // The production build only offers the test sign-in on a preview.
  assert.equal(e2e.env.VERCEL_ENV, 'preview');

  const upload = steps.at(-1);
  assert.ok(upload.uses.startsWith('actions/upload-artifact@'));
  assert.ok(upload.if.includes('!cancelled()'));
  assert.ok(upload.with.path.includes('playwright-report/'));
  assert.ok(upload.with.path.includes('test-results/'));
  assert.ok(!commands.some((command) => command.includes('db/init.sql')));
  assert.ok(!commands.some((command) => command.includes('apt-get')));

  assert.deepEqual(ci.on, {
    push: { branches: ['main'] },
    pull_request: { branches: ['main'] },
  });
});

test('CodeQL cancels superseded scans and analyzes without application installation', () => {
  const codeql = workflow('codeql');
  assert.deepEqual(codeql.concurrency, {
    group: '${{ github.workflow }}-${{ github.ref }}',
    'cancel-in-progress': true,
  });
  const analyze = codeql.jobs.analyze;
  assert.equal(analyze['timeout-minutes'], 10);
  assert.equal(analyze.name, 'Analyze');
  assert.deepEqual(analyze.strategy.matrix.include, [
    { language: 'javascript-typescript', 'build-mode': 'none' },
  ]);
  assert.deepEqual(
    analyze.steps.map((step) => step.uses),
    [
      'actions/checkout@v5',
      'github/codeql-action/init@v4',
      'github/codeql-action/analyze@v4',
    ],
  );
  assert.equal(
    analyze.steps[1].with.queries,
    'security-extended,security-and-quality',
  );
  assert.equal(
    analyze.steps[2].with.category,
    '/language:${{ matrix.language }}',
  );
  assert.deepEqual(codeql.on, {
    push: { branches: ['main'] },
    pull_request: { branches: ['main'] },
    schedule: [{ cron: '0 6 * * 1' }],
  });
});
