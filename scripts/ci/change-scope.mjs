/**
 * Decides whether a change needs the code checks (types, lint, unit tests,
 * build, browser tests) or only touches documentation.
 *
 *   node scripts/ci/change-scope.mjs <base-sha> <head-sha>
 *
 * Writes `code=true` or `code=false` to $GITHUB_OUTPUT. The answer is `false`
 * only when the list of changed files could be read and every file in it is
 * documentation. Anything unexpected (an unknown base, a failing git command,
 * an empty list) answers `true`, so a mistake here costs minutes, never a
 * skipped check.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Files that no check other than formatting, commit messages and the secret
// scan reads. Keep this list short: a path belongs here only when no test,
// build step or runtime code opens it.
const DOCUMENTATION = [/\.md$/i, /^docs\//, /^LICENSE$/];

export function isDocumentation(path) {
  return DOCUMENTATION.some((pattern) => pattern.test(path));
}

/** Whether a change touching `files` must run the code checks. */
export function needsCodeChecks(files) {
  if (files.length === 0) return true;
  return files.some((file) => !isDocumentation(file));
}

/**
 * Files changed on `head` since it diverged from `base`. Renames are listed as
 * a deletion plus an addition, so renaming a source file to `.md` still counts
 * as a code change.
 */
export function changedFiles(base, head, run = execFileSync) {
  const output = run(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`],
    { encoding: 'utf8' },
  );
  return output.split('\0').filter((file) => file.length > 0);
}

/** The decision for a base and head, with the reason for the log. */
export function decide(base, head, run = execFileSync) {
  if (!base || !head) {
    return { code: true, reason: 'no base or head commit to compare' };
  }
  let files;
  try {
    files = changedFiles(base, head, run);
  } catch (error) {
    return {
      code: true,
      reason: `could not list changed files (${error.message.split('\n')[0]})`,
    };
  }
  if (files.length === 0) {
    return { code: true, reason: 'no changed files found' };
  }
  const code = files.filter((file) => !isDocumentation(file));
  if (code.length > 0) {
    return {
      code: true,
      reason: `${code.length} of ${files.length} changed files are not documentation, for example ${code[0]}`,
    };
  }
  return {
    code: false,
    reason: `all ${files.length} changed files are documentation`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [base, head] = process.argv.slice(2);
  const { code, reason } = decide(base, head);
  process.stdout.write(
    code
      ? `Running every check: ${reason}.\n`
      : `Skipping the code checks: ${reason}.\n`,
  );
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `code=${code}\n`);
  }
}
