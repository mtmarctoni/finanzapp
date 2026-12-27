import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

test('a pull request that makes a release needs its entry in Novedades', () => {
  const steps = ci.jobs.quality.steps;
  const position = (command) =>
    steps.findIndex((step) => step.run?.startsWith(command));
  const check = position('node scripts/ci/whats-new.mjs');
  assert.ok(check > position('pnpm install'), 'It needs the release tool');
  assert.ok(steps[check].run.endsWith(' "$BASE_SHA" "$HEAD_SHA"'));
  // It reads the same commits as commitlint, for the same pull requests.
  const commitlint = steps[position('pnpm exec commitlint')];
  assert.equal(steps[check].if, commitlint.if);
  assert.deepEqual(steps[check].env, commitlint.env);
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

test('every place names the Postgres of production', () => {
  // What was tried must be what runs. All files of the repository count, so a
  // new place cannot be forgotten.
  const { stdout } = spawnSync(
    'git',
    ['grep', '-ohE', 'postgres:[0-9]+[a-z0-9.-]*'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' },
  );
  const images = new Set(stdout.trim().split('\n'));
  assert.deepEqual([...images], ['postgres:15-alpine']);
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

const database = workflow('database');
const { trial, change, database: gate } = database.jobs;

test('only main changes production, one run at a time', () => {
  assert.deepEqual(database.on, {
    push: { branches: ['main'] },
    workflow_dispatch: null,
  });
  assert.equal(trial.if, "github.ref == 'refs/heads/main'");
  assert.deepEqual(database.permissions, { contents: 'read' });
  // A newer push must not cancel a run that waits for the owner.
  assert.deepEqual(database.concurrency, {
    group: 'database',
    'cancel-in-progress': false,
  });
  // Without pipefail a failed change in front of "| tee" would look green.
  assert.equal(database.defaults.run.shell, 'bash');
});

test('the key that can change production comes after the yes of the owner', () => {
  assert.deepEqual(Object.keys(database.jobs), ['trial', 'change', 'database']);
  assert.equal(trial.environment.name, 'database-read');
  // Only a job with this environment waits for the owner.
  assert.equal(change.environment, 'database-write');
  assert.equal(change.needs, 'trial');
  assert.equal(change.if, "needs.trial.outputs.new == 'yes'");
  const secrets = (job) =>
    [...JSON.stringify(job).matchAll(/secrets\.(\w+)/g)].map(
      ([, name]) => name,
    );
  assert.deepEqual(secrets(trial), ['DATABASE_READ_URL']);
  assert.deepEqual(secrets(change), [
    'DATABASE_WRITE_URL',
    'NEON_API_KEY',
    'NEON_PROJECT_ID',
  ]);
  assert.deepEqual(secrets(gate), []);

  const steps = change.steps.map((step) => step.run ?? '');
  const restorePoint = steps.findIndex((run) =>
    run.includes('restore-point.sh'),
  );
  const run = steps.findIndex((text) => text.includes('/change/run.sh'));
  assert.ok(restorePoint > 0 && run > restorePoint);
});

test('a change that fails makes its job fail, and the page shows it', () => {
  const { run } = change.steps.at(-1);
  const folder = mkdtempSync(join(tmpdir(), 'finanzapp-database-'));
  try {
    for (const status of [0, 1]) {
      const summary = join(folder, `summary-${status}`);
      writeFileSync(
        join(folder, 'docker'),
        `#!/usr/bin/env bash\necho "the report"\nexit ${status}\n`,
        { mode: 0o755 },
      );
      // As GitHub starts a step with "shell: bash".
      const args = ['--noprofile', '--norc', '-eo', 'pipefail', '-c', run];
      const result = spawnSync('bash', args, {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${folder}:${process.env.PATH}`,
          GITHUB_STEP_SUMMARY: summary,
        },
      });
      assert.equal(result.status, status);
      assert.match(readFileSync(summary, 'utf8'), /^the report$/m);
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('a job with a key runs only our own scripts and Postgres', () => {
  const preview = workflow('database-preview').jobs['preview-database'];
  for (const job of [trial, change, preview]) {
    const [checkout, ...rest] = job.steps;
    // The full hash: a tag can point to other code tomorrow.
    assert.match(checkout.uses, /^actions\/checkout@[0-9a-f]{40}$/);
    assert.equal(checkout.with['persist-credentials'], false);
    for (const step of rest) {
      assert.equal(step.uses, undefined);
      assert.doesNotMatch(step.run, /pnpm|npm|npx|node |curl|wget/);
      assert.equal(step['continue-on-error'], undefined);
    }
    assert.equal(job['continue-on-error'], undefined);
  }
  // Forks and Dependabot get no key for the preview database either.
  assert.match(preview.if, /head\.repo\.full_name == github\.repository/);
  assert.match(preview.if, /github\.actor != 'dependabot\[bot\]'/);
});

test('no workflow prints what Postgres says', () => {
  const folder = new URL('../../.github/workflows/', import.meta.url);
  for (const file of readdirSync(folder)) {
    const text = readFileSync(new URL(file, folder), 'utf8');
    assert.ok(!text.includes('SHOW_ERRORS'), file);
  }
});

test('Vercel gets a green check only when the database is ready', () => {
  assert.equal(gate.if, 'always()');
  assert.deepEqual(gate.needs, ['trial', 'change']);
  assert.equal(gate.name, undefined);
  const [{ env, run }] = gate.steps;
  assert.equal(
    env.RESULT,
    '${{ needs.trial.result }} ${{ needs.trial.outputs.new }} ${{ needs.change.result }}',
  );
  const results = ['success', 'failure', 'cancelled', 'skipped'];
  const green = [];
  for (const first of results) {
    for (const isNew of ['yes', 'no', '']) {
      for (const second of results) {
        const RESULT = `${first} ${isNew} ${second}`;
        const { status } = spawnSync('bash', ['-c', run], {
          env: { ...process.env, RESULT },
        });
        if (status === 0) green.push(RESULT);
      }
    }
  }
  assert.deepEqual(green, ['success yes success', 'success no skipped']);
});
