import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  changedFiles,
  decide,
  isDocumentation,
  needsCodeChecks,
} from './change-scope.mjs';

const SCRIPT = fileURLToPath(new URL('./change-scope.mjs', import.meta.url));

test('only markdown, docs/ and LICENSE count as documentation', () => {
  for (const path of [
    'README.md',
    'AGENTS.md',
    'docs/local-database.md',
    'docs/diagram.png',
    '.github/PULL_REQUEST_TEMPLATE.md',
    'db/migrations/README.MD',
    'LICENSE',
  ]) {
    assert.equal(isDocumentation(path), true, path);
  }
  for (const path of [
    'app/page.tsx',
    'app/docs/page.tsx',
    'content/post.mdx',
    'package.json',
    'pnpm-lock.yaml',
    '.github/workflows/ci.yml',
    'db/migrations/20260101_add_column.sql',
    'e2e/home.spec.ts',
    'notes.md.ts',
    'LICENSE.txt',
  ]) {
    assert.equal(isDocumentation(path), false, path);
  }
});

test('one non-documentation file is enough to need the code checks', () => {
  assert.equal(needsCodeChecks(['README.md', 'docs/a.md']), false);
  assert.equal(needsCodeChecks(['README.md', 'lib/utils.ts']), true);
  assert.equal(needsCodeChecks([]), true);
});

test('an unreadable comparison runs every check', () => {
  const failing = () => {
    throw new Error('fatal: bad object');
  };
  assert.equal(decide('', 'abc').code, true);
  assert.equal(decide('abc', undefined).code, true);
  assert.equal(decide('abc', 'def', failing).code, true);
  assert.equal(decide('abc', 'def', () => '').code, true);
  assert.equal(decide('abc', 'def', () => 'README.md\0').code, false);
  assert.equal(decide('abc', 'def', () => 'README.md\0lib/a.ts\0').code, true);
});

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function repository() {
  const dir = mkdtempSync(join(tmpdir(), 'change-scope-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'ci@example.com');
  git(dir, 'config', 'user.name', 'CI');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'core.hooksPath', '/dev/null');
  writeFileSync(join(dir, 'README.md'), 'one\n');
  writeFileSync(join(dir, 'index.ts'), 'export const a = 1;\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'initial');
  return dir;
}

function commit(dir, message) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

function run(dir, base, head) {
  // Outside the repository, so it never shows up as a changed file.
  const outputDir = mkdtempSync(join(tmpdir(), 'change-scope-output-'));
  const output = join(outputDir, 'output');
  writeFileSync(output, '');
  const result = spawnSync('node', [SCRIPT, base, head], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_OUTPUT: output },
  });
  const written = readFileSync(output, 'utf8');
  rmSync(outputDir, { recursive: true, force: true });
  assert.equal(result.status, 0, result.stderr);
  return written;
}

test('the command reads real history and writes the job output', () => {
  const dir = repository();
  try {
    const base = git(dir, 'rev-parse', 'HEAD');

    writeFileSync(join(dir, 'README.md'), 'two\n');
    const docs = commit(dir, 'docs');
    assert.equal(run(dir, base, docs), 'code=false\n');

    writeFileSync(join(dir, 'index.ts'), 'export const a = 2;\n');
    const code = commit(dir, 'code');
    assert.equal(run(dir, docs, code), 'code=true\n');
    // A docs commit followed by a code commit is a code change as a whole.
    assert.equal(run(dir, base, code), 'code=true\n');

    // Renaming a source file to markdown removes code, so it is a code change.
    git(dir, 'mv', 'index.ts', 'index.md');
    const renamed = commit(dir, 'rename');
    assert.deepEqual(
      changedFiles(code, renamed, (command, args, options) =>
        execFileSync(command, args, { ...options, cwd: dir }),
      ).toSorted(),
      ['index.md', 'index.ts'],
    );
    assert.equal(run(dir, code, renamed), 'code=true\n');

    // A base that does not exist (a new branch pushes all zeros) fails open.
    assert.equal(run(dir, '0'.repeat(40), renamed), 'code=true\n');
    assert.equal(run(dir, '', renamed), 'code=true\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
