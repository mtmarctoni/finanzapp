import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../restore-point.sh', import.meta.url));

/** Run the script against a server that answers like Neon. */
async function restorePoint(answers = {}) {
  const calls = [];
  const server = createServer();
  const reply = async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    const call = `${request.method} ${request.url}`;
    calls.push({ call, body, key: request.headers.authorization });
    const queue = {
      'GET /projects/p1/endpoints/ep-one-123': [
        200,
        { endpoint: { branch_id: 'br-live', host: 'secret-host' } },
      ],
      'POST /projects/p1/branches': [
        201,
        { branch: { id: 'br-new', current_state: 'init' } },
      ],
      'GET /projects/p1/branches/br-new': [
        200,
        { branch: { id: 'br-new', current_state: 'ready' } },
      ],
      ...answers,
    }[call];
    // A list of answers is given one after the other; the last one stays.
    const [status, json] = Array.isArray(queue?.[0])
      ? queue[
          Math.min(calls.filter((c) => c.call === call).length, queue.length) -
            1
        ]
      : (queue ?? [404, { message: 'secret-host' }]);
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(json));
  };
  server.on('request', (request, response) => {
    void reply(request, response);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const child = spawn('bash', [script, '20990101_new'], {
    env: {
      ...process.env,
      DATABASE_URL: 'postgres://owner:secret-word@ep-one-123.example.com/db',
      NEON_API: `http://127.0.0.1:${server.address().port}`,
      NEON_API_KEY: 'secret-key',
      NEON_PROJECT_ID: 'p1',
      PAUSE: '0.01',
    },
  });
  let output = '';
  child.stdout.on('data', (part) => (output += part));
  child.stderr.on('data', (part) => (output += part));
  const [status] = await once(child, 'close');
  server.close();
  assert.doesNotMatch(output, /secret|br-|ep-one/);
  return { status, output, calls };
}

const busy = [423, { code: 'PROJECT_BUSY', message: 'secret-host' }];
const made = [201, { branch: { id: 'br-new', current_state: 'init' } }];
const starting = [200, { branch: { id: 'br-new', current_state: 'init' } }];
const ready = [200, { branch: { id: 'br-new', current_state: 'ready' } }];

describe('the restore point', { concurrency: true }, () => {
  test('copies the branch behind the address, for 30 days', async () => {
    const { status, output, calls } = await restorePoint();
    assert.equal(status, 0, output);
    assert.match(output, /^restore point before-20990101_new-[-0-9]{15}\n$/);
    assert.ok(calls.every(({ key }) => key === 'Bearer secret-key'));
    const { branch, ...rest } = JSON.parse(calls[1].body);
    // With "endpoints" it would also start a computer that costs hours.
    assert.deepEqual(rest, {});
    assert.equal(branch.parent_id, 'br-live');
    assert.equal(`restore point ${branch.name}\n`, output);
    const days = (Date.parse(branch.expires_at) - Date.now()) / 86_400_000;
    assert.ok(days > 29.9 && days < 30, branch.expires_at);
  });

  test('waits while the project is busy, and until it is ready', async () => {
    const { status, output, calls } = await restorePoint({
      'POST /projects/p1/branches': [busy, busy, made],
      'GET /projects/p1/branches/br-new': [starting, starting, ready],
    });
    assert.equal(status, 0, output);
    assert.equal(calls.length, 7);
  });

  const refusals = {
    'the project is another one': [
      { 'GET /projects/p1/endpoints/ep-one-123': [404, {}] },
      /does not have this database \(status 404, no code\)/,
    ],
    'Neon refuses it': [
      {
        'POST /projects/p1/branches': [
          422,
          { code: 'BRANCHES_LIMIT_EXCEEDED', message: 'secret-host' },
        ],
      },
      /did not make it \(status 422, BRANCHES_LIMIT_EXCEEDED\)/,
    ],
    'the project stays busy': [
      { 'POST /projects/p1/branches': [busy, busy] },
      /did not make it \(status 423, PROJECT_BUSY\)/,
    ],
    'it never gets ready': [
      { 'GET /projects/p1/branches/br-new': [starting, starting] },
      /did not become ready/,
    ],
  };
  for (const [name, [answers, reason]] of Object.entries(refusals)) {
    test(`stops when ${name}`, async () => {
      const { status, output } = await restorePoint(answers);
      assert.equal(status, 1, output);
      assert.match(output, /^STOP: no restore point, /);
      assert.match(output, reason);
    });
  }
});
