import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./whats-new.mjs', import.meta.url));

const entry = (title) => `  {
    date: '2026-12-26',
    title: '${title}',
    fixed: ['Una línea.'],
  },
`;

/** A repository whose list holds one release, with a branch on top of it. */
function repository(t) {
  const dir = mkdtempSync(join(tmpdir(), 'whats-new-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  let files = 0;

  const repo = {
    git,
    /** Commits a new file, and the list too when `entries` are given. */
    commit(message, ...entries) {
      writeFileSync(join(dir, `file-${files++}.ts`), '');
      if (entries.length > 0) {
        const list = `export const WHATS_NEW = [\n${entries.join('')}];\n`;
        writeFileSync(join(dir, 'config/whats-new.ts'), list);
      }
      git('add', '-A');
      git('commit', '-q', '-m', message);
    },
    check: (base = 'main', head = 'branch') =>
      spawnSync('node', [SCRIPT, base, head], { cwd: dir, encoding: 'utf8' }),
  };

  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'ci@example.com');
  git('config', 'user.name', 'CI');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  mkdirSync(join(dir, 'config'));
  repo.commit('feat(ui): begin', entry('Vieja'));
  git('switch', '-q', '-c', 'branch');
  return repo;
}

function assertStopped(result) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /^::error /m);
  assert.match(result.stdout, /config\/whats-new\.ts/);
}

function assertPassed(result) {
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

test('a branch that makes a release needs a new entry', (t) => {
  const repo = repository(t);
  repo.commit('test(ui): cover the button');
  repo.commit('fix(ui): press the button');
  repo.commit('docs(ui): describe the button');
  assertStopped(repo.check());

  repo.commit('docs(docs): say it', entry('Nueva'), entry('Vieja'));
  assertPassed(repo.check());
});

test('a branch without a release needs none', (t) => {
  const repo = repository(t);
  repo.commit('docs(ui): describe the button');
  repo.commit('chore(deps): bump a package');
  assertPassed(repo.check());
});

test('a change of an old entry is no new entry', (t) => {
  const repo = repository(t);
  const moved = entry('Vieja, corregida').replace('12-26', '12-25');
  repo.commit('feat(ui): add a button', moved);
  assertStopped(repo.check());
});

test('only the entries of the branch itself count', (t) => {
  const repo = repository(t);
  repo.commit('feat(ui): add a button');
  repo.git('switch', '-q', 'main');
  repo.commit('feat(ui): add a page', entry('Otra'), entry('Vieja'));
  assertStopped(repo.check());

  repo.git('switch', '-q', 'branch');
  repo.commit('docs(docs): say it', entry('Nueva'), entry('Vieja'));
  assertPassed(repo.check());
});

test('commits that cannot be read stop the check', (t) => {
  const repo = repository(t);
  repo.commit('docs(ui): describe the button');
  assert.notEqual(repo.check('0'.repeat(40)).status, 0);
  assert.notEqual(repo.check('').status, 0);
});
