/**
 * Stops a pull request that makes a release but does not say on the page
 * "Novedades" what it brings.
 *
 *   node scripts/ci/whats-new.mjs <base> <head>
 *
 * semantic-release itself says whether the commits make a release, with the
 * settings of release.config.mjs, so this check always agrees with it. Such a
 * branch must add an entry to the list; a change of an old entry is not enough.
 */
import { execFileSync } from 'node:child_process';

import { analyzeCommits } from '@semantic-release/commit-analyzer';

import releaseConfig from '../../release.config.mjs';

const LIST = 'config/whats-new.ts';

const [base, head] = process.argv.slice(2);
// Git reads a missing name as HEAD, and then finds no commits to check.
if (!base || !head) throw new Error('Give the base and the head to compare.');

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

const [, options] = releaseConfig.plugins.find(
  ([name]) => name === '@semantic-release/commit-analyzer',
);
const messages = git('log', '-z', '--format=%B', `${base}..${head}`);
const release = await analyzeCommits(options, {
  cwd: process.cwd(),
  logger: { log() {} },
  commits: messages.split('\0').map((message) => ({ message })),
});

const diff = git('diff', '--unified=0', `${base}...${head}`, '--', LIST);
const count = (pattern) => diff.match(pattern)?.length ?? 0;
const added = count(/^\+.*\bdate: '/gm) - count(/^-.*\bdate: '/gm);

if (!release) {
  process.stdout.write('This branch makes no release: no entry needed.\n');
} else if (added > 0) {
  process.stdout.write(`This branch adds its entry to ${LIST}.\n`);
} else {
  process.stdout.write(
    `::error file=${LIST}::This branch makes a release, but the page Novedades does not say what it brings. Add an entry at the top of ${LIST}. AGENTS.md says how to write it.\n`,
  );
  process.exitCode = 1;
}
