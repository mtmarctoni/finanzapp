import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./try-new-files.sh', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'finanzapp-try-'));
after(() => rmSync(root, { recursive: true }));

function must(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

// docker and pnpm only write down what they are asked to do, and which files
// the folder has at that moment. git is real.
const bin = join(root, 'bin');
mkdirSync(bin);
for (const name of ['docker', 'pnpm']) {
  writeFileSync(
    join(bin, name),
    `#!/usr/bin/env bash
echo "${name} $* | $(ls db/migrations | paste -s -d ' ' -) | \${POSTGRES_URL:-}" >> "$CALLS"
if [ "$*" = "\${FAIL:-}" ]; then exit 1; fi
`,
    { mode: 0o755 },
  );
}

/** A repository with one commit for each step: files to write, null to remove. */
function repository(name, steps) {
  const cwd = join(root, name);
  mkdirSync(join(cwd, 'db/migrations'), { recursive: true });
  const git = (...args) => must('git', args, cwd);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.hooksPath', '/dev/null');
  const commits = steps.map((files, i) => {
    for (const [file, text] of Object.entries(files)) {
      const path = join(cwd, 'db/migrations', file);
      if (text === null) rmSync(path);
      else writeFileSync(path, text);
    }
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', `step ${i}`);
    return git('rev-parse', 'HEAD');
  });
  return {
    commits,
    run: (base, env = {}) => {
      const calls = join(root, `${name}.calls`);
      const result = spawnSync('bash', [script, base], {
        cwd,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          CALLS: calls,
          ...env,
        },
      });
      const lines = existsSync(calls)
        ? readFileSync(calls, 'utf8').trim().split('\n')
        : [];
      // The copy of the live version is gone at the end.
      assert.equal(git('worktree', 'list').split('\n').length, 1);
      return { status: result.status, output: result.stdout, lines };
    },
  };
}

test('does nothing without a new migration', () => {
  const { commits, run } = repository('none', [{ 'a.sql': '1' }, {}]);
  const result = run(commits[0]);
  assert.equal(result.status, 0);
  assert.equal(result.output, 'no new migration\n');
  assert.deepEqual(result.lines, []);
});

test('runs a new file on the rows of main, and then the tests of main', () => {
  const { commits, run } = repository('new', [
    { 'a.sql': '1' },
    { 'b.sql': '2' },
  ]);
  const { status, output, lines } = run(commits[0]);
  assert.equal(status, 0, output);
  assert.doesNotMatch(output, /::warning/);
  assert.match(output, /The version that is live: \w+ step 0/);
  const [make, before, install, rows, change, tests] = lines;
  assert.equal(lines.length, 6);
  assert.match(make, /^docker compose exec .*CREATE DATABASE try/);
  assert.match(
    before,
    /^docker compose run .*\/try -v .*:\/live:ro -e MIGRATIONS=\/live migrate \|/,
  );
  assert.match(
    install,
    /^pnpm install --frozen-lockfile \| a\.sql \| .*@localhost:\d+\/try$/,
  );
  assert.match(rows, /^pnpm reset:test \| a\.sql \| .*@localhost:\d+\/try$/);
  assert.match(
    change,
    /^docker compose run .*\/try migrate \| a\.sql b\.sql \|/,
  );
  assert.match(tests, /^pnpm test:db \| a\.sql \| .*@localhost:\d+\/try$/);
});

test('fails when the live version does not work after the change', () => {
  const { commits, run } = repository('fails', [
    { 'a.sql': '1' },
    { 'b.sql': '2' },
  ]);
  assert.notEqual(run(commits[0], { FAIL: 'test:db' }).status, 0);
});

test('takes the version from before a file that production refused', () => {
  const steps = [
    { 'a.sql': '1' },
    { 'b.sql': 'wrong' },
    { 'c.sql': '3' },
    { 'b.sql': 'also wrong' },
  ];
  const changed = repository('changed', [...steps, { 'b.sql': 'right' }]);
  const first = changed.run(changed.commits[3]);
  assert.equal(first.status, 0, first.output);
  assert.match(first.output, /::warning file=db\/migrations\/b\.sql::/);
  assert.match(first.output, /The version that is live: \w+ step 0/);
  assert.match(first.lines[3], /^pnpm reset:test \| a\.sql \|/);
  assert.match(first.lines[4], / migrate \| a\.sql b\.sql c\.sql \|/);

  const removed = repository('removed', [
    ...steps,
    { 'b.sql': null, 'c.sql': '4' },
  ]);
  const second = removed.run(removed.commits[3]);
  assert.equal(second.status, 0, second.output);
  assert.match(second.output, /The version that is live: \w+ step 0/);
  assert.match(second.lines[4], / migrate \| a\.sql c\.sql \|/);
});
