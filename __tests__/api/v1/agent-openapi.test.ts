/** @jest-environment node */

import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { GET } from '@/app/api/v1/agent/openapi.json/route';
import { unknownAddress } from '@/lib/agent/http';
import { parseSaveRequest } from '@/lib/agent/request';
import { saveRequestSchema } from '@/lib/agent/schema';
import { verifyApiKey } from '@/lib/api-keys';

jest.mock('@/lib/api-keys', () => ({ verifyApiKey: jest.fn() }));

interface Operation {
  operationId: string;
  parameters?: { name: string; in: string; description: string }[];
  requestBody?: {
    content: {
      'application/json': {
        schema: { properties: Record<string, { description?: string }> };
        examples: Record<
          string,
          { summary: string; value: { frase?: string } }
        >;
      };
    };
  };
  responses: Record<string, unknown>;
}

interface Description {
  openapi: string;
  info: { description: string };
  servers: { url: string }[];
  security: Record<string, string[]>[];
  components: { securitySchemes: Record<string, unknown> };
  paths: Record<string, Record<string, Operation>>;
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const FOLDER = join(process.cwd(), 'app/api/v1/agent');
const NOW = new Date('2026-12-25T17:30:00Z');

/** Every route file under /api/v1/agent: its folder, and what it exports. */
const ROUTES = readdirSync(FOLDER, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('route.ts'))
  .map((file) => ({
    folder: file.replace(/\/route\.ts$/, ''),
    // oxlint-disable-next-line typescript/no-require-imports -- a path that is only known here
    exported: require(join(FOLDER, file)) as Record<string, unknown>,
  }));

let doc: Description;
let saveEntry: Operation;

beforeAll(async () => {
  const response = GET(
    new Request('https://finanzapp.example/api/v1/agent/openapi.json'),
  );
  doc = (await response.json()) as Description;
  saveEntry = doc.paths['/api/v1/agent/entries'].post;
});

const body = () => {
  const content = saveEntry.requestBody?.content['application/json'];
  if (!content) throw new Error('saveEntry has no body');
  return content;
};

describe('the description for agents', () => {
  it('describes every address and method that exists, and no other', () => {
    const exported = ROUTES.filter(
      ({ folder }) => folder !== '[[...path]]' && folder !== 'openapi.json',
    ).flatMap(({ folder, exported: route }) =>
      METHODS.filter((method) => route[method] !== unknownAddress).map(
        (method) => `${method} /api/v1/agent/${folder}`,
      ),
    );
    const described = Object.entries(doc.paths).flatMap(([path, operations]) =>
      Object.keys(operations).map(
        (method) => `${method.toUpperCase()} ${path}`,
      ),
    );
    expect(described.toSorted()).toEqual(exported.toSorted());
    expect(described).toHaveLength(2);
  });

  it('has an answer in JSON for all five methods at every address', () => {
    expect(ROUTES.map(({ folder }) => folder).toSorted()).toEqual([
      '[[...path]]',
      'entries',
      'guide',
      'openapi.json',
    ]);
    for (const { exported } of ROUTES) {
      for (const method of METHODS) {
        expect(exported[method]).toEqual(expect.any(Function));
      }
    }
  });

  it('says first that it never moves money', () => {
    expect(doc.info.description.slice(0, 200)).toMatch(
      /only writes down purchases.*never moves money/,
    );
  });

  it('has examples that the code takes', () => {
    const examples = Object.values(body().examples);
    expect(examples).toHaveLength(4);
    for (const example of examples) {
      expect(parseSaveRequest(example.value, NOW).ok).toBe(true);
      expect(`"${example.value.frase}"`).toBe(example.summary);
    }
  });

  it('asks for the words of the person, of any length', () => {
    const { frase } = body().schema.properties;
    expect(frase).toMatchObject({ type: 'string' });
    expect(frase).not.toHaveProperty('maxLength');
    expect(doc.info.description).toContain(
      'FinanzApp fills it in from earlier entries. Put their own words in `frase`.',
    );
  });

  it('names every field of a request with a description', () => {
    const fields = body().schema.properties;
    expect(Object.keys(fields)).toEqual(Object.keys(saveRequestSchema.shape));
    for (const field of Object.values(fields)) {
      expect(field.description).toBeTruthy();
    }
  });

  it('describes every status the code answers with', () => {
    expect(Object.keys(saveEntry.responses)).toEqual([
      '200',
      '201',
      '400',
      '401',
      '403',
      '422',
      '429',
      '500',
    ]);
    const { get: getGuide } = doc.paths['/api/v1/agent/guide'];
    expect(Object.keys(getGuide.responses)).toEqual([
      '200',
      '401',
      '403',
      '429',
      '500',
    ]);
  });

  it('says how to send the key and the name of a purchase', () => {
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.components.securitySchemes).toEqual({
      apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      bearer: { type: 'http', scheme: 'bearer' },
    });
    // One of the two is enough.
    expect(doc.security).toEqual([{ apiKey: [] }, { bearer: [] }]);
    expect(saveEntry.parameters).toMatchObject([
      { name: 'Idempotency-Key', in: 'header' },
    ]);
  });

  it('holds no `$schema`, which only a whole document may have', () => {
    expect(JSON.stringify(doc)).not.toContain('$schema');
  });

  it('needs no key and holds nothing private', () => {
    // The request in `beforeAll` has no key.
    expect(verifyApiKey).not.toHaveBeenCalled();
    expect(doc.servers).toEqual([{ url: 'https://finanzapp.example' }]);
  });
});
