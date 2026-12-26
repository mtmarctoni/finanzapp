import { z } from 'zod';

import { MAX_DATO_UNIDAD_LENGTH } from '@/lib/entries/dato';
import { MAX_EUROS } from '@/lib/entries/limits';
import { MAX_TAG_LENGTH, MAX_TAGS } from '@/lib/entries/tags';
import { usableComercio } from '@/lib/filing/comercio';

/**
 * What an agent sends and gets. These schemas check a request, give the types
 * of the answers and become the OpenAPI description, so the three agree.
 *
 * A `.refine()` does not show in the description. `lib/agent/request.ts` says
 * the rule in its answer when a request breaks it.
 */

/** Every text column of an entry holds this much. */
const MAX_TEXT_LENGTH = 255;

const text = () => z.string().max(MAX_TEXT_LENGTH);

const datoSchema = z.strictObject({
  valor: z.number(),
  unidad: z.string().max(MAX_DATO_UNIDAD_LENGTH),
});

/** One purchase or income. In the order in which mistakes are answered. */
export const saveRequestSchema = z.strictObject({
  importe: z
    .number()
    .positive()
    .max(MAX_EUROS)
    // Not `multipleOf`: a checker that divides floats would refuse 19.99.
    .refine((euros) => Math.round(euros * 100) / 100 === euros)
    .optional()
    .meta({
      description:
        'Euros, the whole payment, also on a shared account. Leave it out when it is not known. Never send 0 or a guess. An amount in another currency goes in `nota`, for example "1.200 JPY".',
      examples: [43.2],
    }),
  comercio: text()
    .refine((name) => usableComercio(name) !== '')
    .optional()
    .meta({
      description:
        'The name of the shop, as the person said it. Only a name, not "a bar". Look up a nickname first, in the notes that the person keeps for you.',
      examples: ['Mercadona'],
    }),
  categoria: z
    .string()
    .optional()
    .meta({
      description:
        '"Categoría > Qué", as the guide lists it under `categorias`. Send it when the person said what they bought or how to file it, not when they only named the shop. A new Qué is allowed under a name of `categorias_base`.',
      examples: ['Coche > Gasolina'],
    }),
  pago: text()
    .optional()
    .meta({
      description:
        'Payment method, as the guide lists it under `pagos`. Leave it out when the person did not say it.',
      examples: ['Efectivo'],
    }),
  dia: z.iso
    .date()
    .optional()
    .meta({
      description:
        'The day in Madrid, such as 2026-12-25. Leave it out for today. For another day count from `hoy` in the guide, not from your own clock.',
      examples: ['2026-12-25'],
    }),
  hora: z
    .string()
    .regex(/^([01]?\d|2[0-3]):[0-5]\d$/)
    .optional()
    .meta({
      description:
        'The time in Madrid, such as 18:30. Leave it out for a purchase that was just made.',
      examples: ['18:30'],
    }),
  accion: z
    .enum(['Gasto', 'Ingreso'])
    .optional()
    .meta({
      description:
        'Gasto (money spent, the default) or Ingreso (money received, such as a refund).',
      examples: ['Gasto'],
    }),
  nota: text()
    .optional()
    .meta({
      description:
        'Something the person wants to keep and that has no field of its own.',
      examples: ['Regalo para Marta'],
    }),
  etiquetas: z
    .array(z.string().max(MAX_TAG_LENGTH))
    .max(MAX_TAGS)
    .optional()
    .meta({
      description: 'Tags, as the guide lists them. A new one is allowed.',
      examples: [['viaje']],
    }),
  dato: datoSchema.optional().meta({
    description: 'A measured number with its unit, such as 45.2 L.',
    examples: [{ valor: 45.2, unidad: 'L' }],
  }),
  quien: text()
    .optional()
    .meta({
      description:
        'Who paid, as the guide lists it under `personas`. Leave it out for the owner.',
      examples: ['Yo'],
    }),
  dudoso: z
    .boolean()
    .optional()
    .meta({
      description:
        'true when you are not sure that you understood the person. The entry then waits for the owner.',
      examples: [true],
    }),
  // No maximum: a long sentence must never refuse a save.
  frase: z
    .string()
    .optional()
    .meta({
      description:
        'What the person said, word for word, in their language. FinanzApp only keeps it next to the entry, so that the owner can see later what you were told.',
      examples: ['15 euros de gasolina en Repsol'],
    }),
});

/**
 * An entry in an answer. It has the names of a request, so an agent can send
 * back what it read. It describes what is stored, so it has no limits.
 */
export const agentEntrySchema = z.strictObject({
  id: z.string(),
  importe: z.number().nullable().meta({
    description: 'Euros, the whole payment. null while it is not known.',
  }),
  mi_parte: z.number().optional().meta({
    description:
      'Only on the shared account: the half that counts for the owner.',
  }),
  comercio: z.string().nullable().meta({
    description: 'The shop, in the spelling of the owner.',
  }),
  categoria: z.string().meta({ description: '"Categoría > Qué".' }),
  pago: z.string().meta({ description: 'Payment method.' }),
  dia: z.string().meta({ description: 'The day in Madrid.' }),
  hora: z.string().nullable().meta({
    description: 'The time in Madrid. null when only the day is known.',
  }),
  // The owner can turn a stored entry into an investment in the app.
  accion: z.enum(['Gasto', 'Ingreso', 'Inversión']),
  nota: z.string().nullable(),
  etiquetas: z.array(z.string()).meta({ description: 'Tags.' }),
  dato: z
    .strictObject({ valor: z.number(), unidad: z.string() })
    .nullable()
    .meta({ description: 'A measured number with its unit.' }),
  quien: z.string().meta({ description: 'Who paid.' }),
  por_revisar: z.boolean().meta({
    description: 'true while the entry waits for the owner in the app.',
  }),
  motivos: z.array(z.string()).meta({
    description: 'Why it waits, in Spanish. Empty when it does not wait.',
  }),
});

export type AgentEntry = z.infer<typeof agentEntrySchema>;

/**
 * What an agent reads first: today's date and the owner's own names, the most
 * used first. It leaves FinanzApp, so it holds no amounts.
 */
export const guideSchema = z.strictObject({
  status: z.literal('ok'),
  message: z.string().meta({ description: 'The date and time, in Spanish.' }),
  hoy: z
    .strictObject({
      dia: z.string().meta({ description: 'Today, such as 2026-12-25.' }),
      dia_semana: z
        .string()
        .meta({ description: 'The day of the week, in Spanish.' }),
      hora: z.string().meta({ description: 'The time now, such as 18:30.' }),
    })
    .meta({ description: 'Now, in Madrid. Count other days from here.' }),
  categorias: z.array(z.string()).meta({
    description:
      'The lines "Categoría > Qué" of the last 24 months, as the field `categoria` takes them.',
  }),
  categorias_base: z.array(z.string()).meta({
    description:
      'Every Categoría. A new Qué is allowed under each of them: "Categoría > new Qué".',
  }),
  pagos: z.array(z.string()).meta({ description: 'Payment methods.' }),
  comercios: z.array(z.string()).meta({
    description: 'Shops that FinanzApp knows. Another one is allowed.',
  }),
  etiquetas: z
    .array(z.string())
    .meta({ description: 'Tags. A new one is allowed.' }),
  personas: z.array(z.string()).meta({
    description: 'Who can have paid. "Yo" is the owner.',
  }),
  por_revisar: z.number().meta({
    description: 'How many entries wait for the owner in the app.',
  }),
});

export type Guide = z.infer<typeof guideSchema>;

/** The entry is saved, finished or waiting for the owner. */
export const savedAnswerSchema = z.strictObject({
  status: z.enum(['saved', 'needs_review']).meta({
    description:
      'saved: finished. needs_review: saved too, and it waits in the app for the owner.',
  }),
  message: z.string().meta({ description: 'One sentence for the person.' }),
  entry: agentEntrySchema,
  similar: agentEntrySchema.optional().meta({
    description:
      'An entry of the same day that may be the same purchase. It is another entry, and it stays.',
  }),
});

/** The same request was already saved. Nothing was added. */
export const duplicateAnswerSchema = z.strictObject({
  status: z.literal('duplicate'),
  message: z.string().meta({ description: 'One sentence for the person.' }),
  entry: agentEntrySchema.meta({ description: 'The entry that is there.' }),
});

/** A mistake the agent can correct. Nothing was saved. */
export const invalidAnswerSchema = z.strictObject({
  status: z.literal('invalid'),
  message: z.string().meta({ description: 'What is wrong, and what to send.' }),
  field: z.string().optional().meta({ description: 'The field to correct.' }),
  allowed: z
    .array(z.string())
    .optional()
    .meta({ description: 'The values that this field takes.' }),
});

/** Too many requests in a minute, or too many saves in a day. */
export const rateLimitedAnswerSchema = z.strictObject({
  status: z.literal('rate_limited'),
  message: z.string().meta({ description: 'One sentence for the person.' }),
  retryAfter: z.number().meta({
    description: 'Seconds to wait before the next request.',
  }),
});

/** No key, the wrong key, no such address, or FinanzApp failed. */
export const errorAnswerSchema = z.strictObject({
  status: z.enum(['unauthorized', 'wrong_key', 'not_found', 'error']),
  message: z.string().meta({ description: 'One sentence for the person.' }),
});
