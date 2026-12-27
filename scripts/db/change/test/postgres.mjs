// A throwaway Postgres 15 for the tests of this folder. It has no network and
// keeps its data in memory. Every row in it is invented.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const change = fileURLToPath(new URL('..', import.meta.url));
const migrations = fileURLToPath(
  new URL('../../../../db/migrations', import.meta.url),
);
const box = `finanzapp-change-test-${process.pid}`;

async function docker(args, input = '') {
  return await new Promise((resolve, reject) => {
    const child = spawn('docker', args);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (part) => (stdout += part));
    child.stderr.on('data', (part) => (stderr += part));
    child.stdin.on('error', () => {}); // it ended before it read everything
    child.on('error', reject);
    child.on('close', (status) => {
      resolve({ status, stdout, stderr, output: stdout + stderr });
    });
    child.stdin.end(input);
  });
}

async function must(running) {
  const result = await running;
  if (result.status !== 0) throw new Error(result.output);
  return result.stdout.trim();
}

/** Works also when the start failed halfway. */
export const stopPostgres = async () => await docker(['rm', '-f', box]);

export async function startPostgres() {
  const volumes = [
    '-v',
    `${change}:/change:ro`,
    '-v',
    `${migrations}:/migrations:ro`,
  ];
  const options = [
    '--rm',
    '--network',
    'none',
    '--add-host',
    'some-host.invalid:192.0.2.1',
    '--tmpfs',
    '/var/lib/postgresql/data',
  ];
  const trust = 'POSTGRES_HOST_AUTH_METHOD=trust';
  await must(
    docker([
      'run',
      '-d',
      '--name',
      box,
      ...options,
      ...volumes,
      '-e',
      trust,
      'postgres:15-alpine',
    ]),
  );

  /** Run a shell command in the container. */
  const sh = async (command, { env = {}, input } = {}) => {
    const flags = Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
    return await docker(
      ['exec', '-i', ...flags, box, 'bash', '-c', command],
      input,
    );
  };
  /** Run SQL and give back what it prints, one line for each row. */
  const sql = async (database, text) =>
    await must(
      sh(`psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d ${database}`, {
        input: text,
      }),
    );

  // The image starts Postgres twice. Only the second one listens on TCP.
  await must(
    sh(
      'for i in $(seq 1 120); do pg_isready -q -h 127.0.0.1 && exit; sleep 0.25; done; exit 1',
    ),
  );

  return {
    box,
    docker,
    sh,
    sql,
    /** The address of a database, for a script inside the container. */
    url: (database) => `postgres:///${database}?user=postgres`,
    /** Make a database, empty or as a copy of another one. */
    create: async (database, template = 'template0') =>
      await sql(
        'postgres',
        `CREATE DATABASE ${database} TEMPLATE ${template};`,
      ),
    /** Make a folder with the files of the repository and with `extra`. */
    async folder(path, extra = {}) {
      await must(sh(`cp -R /migrations ${path}`));
      for (const [name, text] of Object.entries(extra)) {
        await must(sh(`cat > '${path}/${name}'`, { input: text }));
      }
    },
  };
}
