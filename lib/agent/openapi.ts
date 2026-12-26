import { z } from 'zod';

import {
  duplicateAnswerSchema,
  errorAnswerSchema,
  guideSchema,
  invalidAnswerSchema,
  rateLimitedAnswerSchema,
  savedAnswerSchema,
  saveRequestSchema,
} from '@/lib/agent/schema';

/**
 * The description that an agent connects with, made from the schemas that
 * check its requests. It needs no key, so it holds nothing private.
 */

const DESCRIPTION = `FinanzApp is a private expense diary. It only writes down purchases that have already happened. It never moves money, and it cannot pay, order or charge anything.

1. Call getGuide first. It changes nothing. It gives today's date in Madrid and the owner's own names for categories, payment methods, shops, tags and people.
2. When the person says that they spent or received money, call saveEntry once for each purchase. Send what the person said and leave out the rest: FinanzApp fills it in from earlier entries. Put their own words in \`frase\`. Save also when something is missing, such as the amount.
3. Tell the person \`message\`. It is one sentence in Spanish; translate it when you speak another language.
4. \`needs_review\` means that the entry is saved and waits in the app for the owner. \`motivos\` says why.
5. \`invalid\` means that nothing was saved. Correct the field that it names and send the request again.
6. You cannot change or delete an entry here. When the person corrects something that is already saved, do not send the purchase again, because that makes a second entry. Ask them to correct it in FinanzApp, under Registros.`;

const IDEMPOTENCY_KEY =
  'Make up one name for each purchase, such as a UUID. Send the same one when you repeat a request because the line broke.';

const EXAMPLES = {
  mercadona: {
    summary: '"3 euros in Mercadona with Revolut"',
    value: {
      importe: 3,
      comercio: 'Mercadona',
      pago: 'Revolut',
      frase: '3 euros in Mercadona with Revolut',
    },
  },
  gas: {
    summary: '"15 euros on gas at Repsol"',
    value: {
      importe: 15,
      comercio: 'Repsol',
      categoria: 'Coche > Gasolina',
      frase: '15 euros on gas at Repsol',
    },
  },
  parking: {
    summary: '"5 for parking, cash"',
    value: {
      importe: 5,
      categoria: 'Coche > Parking',
      pago: 'Efectivo',
      frase: '5 for parking, cash',
    },
  },
  ramen: {
    summary: '"1,200 yen for ramen"',
    value: {
      categoria: 'Comida > Restaurantes',
      nota: '1.200 JPY',
      frase: '1,200 yen for ramen',
    },
  },
};

/** Without `$schema`, which belongs to a whole document. */
function jsonSchema(schema: z.ZodType) {
  const { $schema: _$schema, ...rest } = z.toJSONSchema(schema);
  return rest;
}

const answer = (description: string, schema: z.ZodType) => ({
  description,
  content: { 'application/json': { schema: jsonSchema(schema) } },
});

/** What both operations can answer when they do not get to their work. */
const KEY_ANSWERS = {
  401: answer('No key, or a key that is no longer valid.', errorAnswerSchema),
  403: answer('A key that is not for an agent.', errorAnswerSchema),
};
const FAILED = {
  500: answer('FinanzApp failed. Nothing was saved.', errorAnswerSchema),
};

/** OpenAPI 3.1.0. `origin`: the address FinanzApp was asked at. */
export function describeAgentApi(origin: string): object {
  return {
    openapi: '3.1.0',
    info: { title: 'FinanzApp', version: '1.0.0', description: DESCRIPTION },
    servers: [{ url: origin }],
    // One of the two is enough.
    security: [{ apiKey: [] }, { bearer: [] }],
    paths: {
      '/api/v1/agent/guide': {
        get: {
          operationId: 'getGuide',
          summary: "Today's date in Madrid and the owner's own names",
          description: 'Call this first. It changes nothing.',
          responses: {
            200: answer('The guide.', guideSchema),
            ...KEY_ANSWERS,
            429: answer(
              'More than 60 requests in a minute.',
              rateLimitedAnswerSchema,
            ),
            ...FAILED,
          },
        },
      },
      '/api/v1/agent/entries': {
        post: {
          operationId: 'saveEntry',
          summary: 'Write down one purchase or income that already happened',
          description:
            'Send at least one of `importe`, `comercio` and `categoria`, and only what the person said. One request for each purchase, never a list.',
          parameters: [
            {
              name: 'Idempotency-Key',
              in: 'header',
              required: false,
              description: IDEMPOTENCY_KEY,
              schema: { type: 'string' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: jsonSchema(saveRequestSchema),
                examples: EXAMPLES,
              },
            },
          },
          responses: {
            200: answer(
              'The same request was already saved. Nothing was added.',
              duplicateAnswerSchema,
            ),
            201: answer(
              'Saved, finished or waiting for the owner.',
              savedAnswerSchema,
            ),
            400: answer(
              'The body is not JSON. Nothing was saved.',
              invalidAnswerSchema,
            ),
            ...KEY_ANSWERS,
            422: answer(
              'A field to correct. Nothing was saved.',
              invalidAnswerSchema,
            ),
            429: answer(
              'More than 60 requests in a minute, or 100 saves in a day. Nothing was saved.',
              rateLimitedAnswerSchema,
            ),
            ...FAILED,
          },
        },
      },
    },
    components: {
      securitySchemes: {
        apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        bearer: { type: 'http', scheme: 'bearer' },
      },
    },
  };
}
