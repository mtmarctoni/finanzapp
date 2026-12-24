/**
 * Reads real screenshots with the real reader and compares the answers with
 * what a person wrote down:
 *
 *   pnpm captures:check <folder> [--pairs <file>] [--today YYYY-MM-DD]
 *     [--only 1.jpg,3.jpg] [--wait <seconds>]
 *
 * `<folder>/expected.json` holds the right answers; docs/screenshot-capture.md
 * shows its format. It calls Groq, so every picture costs one read of the
 * daily limit. It writes no file and needs no database. The pictures and their
 * expected file are private: keep them outside the repository.
 *
 * Ends with code 1 when a counted field differs or a read fails.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import type { z } from 'zod';

import { pairLine } from '@/lib/filing/pairs';
import { readPaymentImage } from '@/lib/receipts/extract';
import { validateImageUpload } from '@/lib/receipts/image';

import {
  compareRead,
  describePair,
  expectedSchema,
  pairsSchema,
  toPairs,
  totals,
  type FieldResult,
} from './check-captures-compare';

/** Groq's limit of tokens per minute allows a little under two reads. */
const DEFAULT_WAIT_SECONDS = 35;

const USAGE =
  'Uso: pnpm captures:check <carpeta> [--pairs <archivo>] [--today YYYY-MM-DD] [--only 1.jpg,3.jpg] [--wait <segundos>]';

async function readJson<T>(file: string, schema: z.ZodType<T>): Promise<T> {
  return schema.parse(JSON.parse(await readFile(file, 'utf8')));
}

function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      pairs: { type: 'string' },
      today: { type: 'string' },
      only: { type: 'string' },
      wait: { type: 'string' },
    },
  });
  if (positionals.length !== 1) throw new Error(USAGE);

  // Noon UTC is the same calendar day in Madrid all year.
  const now = values.today ? new Date(`${values.today}T12:00:00Z`) : undefined;
  if (now && Number.isNaN(now.getTime())) {
    throw new Error(`--today no es una fecha: ${values.today}`);
  }
  const wait = Number(values.wait ?? DEFAULT_WAIT_SECONDS);
  if (!Number.isFinite(wait) || wait < 0) {
    throw new Error(`--wait no es un número de segundos: ${values.wait}`);
  }
  return {
    folder: positionals[0],
    pairsFile: values.pairs,
    only: values.only?.split(',').map((name) => name.trim()),
    now,
    wait,
  };
}

async function readPicture(file: string, clases: string[], now?: Date) {
  const bytes = await readFile(file);
  const image = await validateImageUpload(
    new File([new Uint8Array(bytes)], path.basename(file)),
  );
  const read = await readPaymentImage(image, {
    endpoint: 'captures:check',
    clases,
    now,
  });
  if (!read.success) {
    // No attempt at all means that no model is configured.
    throw new Error(read.attempts.join('; ') || 'falta GROQ_API_KEY');
  }
  return read.facts;
}

async function main(): Promise<boolean> {
  const { folder, pairsFile, only, now, wait } = options();
  const { rows } = await readJson(
    path.join(folder, 'expected.json'),
    expectedSchema,
  );
  const unknown = only?.filter(
    (name) => !rows.some((row) => row.file === name),
  );
  if (unknown?.length) {
    throw new Error(`No están en expected.json: ${unknown.join(', ')}`);
  }
  const selected = only ? rows.filter((row) => only.includes(row.file)) : rows;
  const clases = toPairs(
    pairsFile ? await readJson(pairsFile, pairsSchema) : rows,
  ).map(pairLine);

  const results: FieldResult[] = [];
  let failed = 0;
  for (const [index, row] of selected.entries()) {
    if (index > 0) await sleep(wait * 1000);
    console.log(`\n${row.file}`);
    try {
      const facts = await readPicture(path.join(folder, row.file), clases, now);
      const compared = compareRead(row, facts);
      results.push(...compared);
      for (const { field, expected, read } of compared.filter((r) => !r.ok)) {
        console.log(`  ${field}: esperado ${expected}, leído ${read}`);
      }
      if (compared.every((result) => result.ok)) console.log('  todo igual');
      console.log(`  par (no cuenta): ${describePair(row, facts)}`);
    } catch (error) {
      failed += 1;
      console.log(
        `  no se pudo leer: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  console.log('\nTotal');
  for (const line of totals(results)) console.log(`  ${line}`);
  if (failed > 0) console.log(`  lecturas fallidas: ${failed}`);
  return failed === 0 && results.every((result) => result.ok);
}

main().then(
  (ok) => {
    process.exitCode = ok ? 0 : 1;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
