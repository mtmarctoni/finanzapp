import { z } from 'zod';

import { MAX_DATO_UNIDAD_LENGTH } from '@/lib/entries/dato';
import {
  applyJoyntlandaSplit,
  applyTimezoneShift,
  autoCorrectFecha,
} from '@/lib/entries/normalize';
import { MAX_TAG_LENGTH, MAX_TAGS, normalizeTags } from '@/lib/entries/tags';
import { logger } from '@/lib/logger';

import { normalizeCategory } from './categories';

/** The fields this API added for tags and a dato, in its schema order. */
export const ENTRY_FIELD_KEYS = ['tags', 'dato_valor', 'dato_unidad'] as const;

const DATO_PAIR_MESSAGE = 'dato_valor and dato_unidad must be sent together';

/**
 * Valid values for accion field
 */
const AccionEnum = z.enum(['Ingreso', 'Gasto', 'Inversión']);

/**
 * Schema for creating a finance entry via the public API.
 */
export const CreateEntrySchema = z
  .object({
    fecha: z.iso
      .datetime({
        error: 'fecha must be a valid ISO 8601 datetime string',
      })
      .transform((val) => applyTimezoneShift(autoCorrectFecha(val))),
    tipo: z
      .string()
      .min(1)
      .max(255)
      .transform((val) => {
        const normalized = normalizeCategory(val);
        if (normalized !== val) {
          logger.info(
            `[API Validation] Normalized category: "${val}" -> "${normalized}"`,
          );
        }
        return normalized;
      }),
    accion: AccionEnum,
    que: z.string().min(1).max(255),
    plataforma_pago: z.string().min(1).max(255),
    cantidad: z.number().positive('cantidad must be a positive number'),
    detalle1: z.string().max(255).optional().nullable(),
    detalle2: z.string().max(255).optional().nullable(),
    quien: z.string().min(1).max(255).optional().default('Yo'),
    tags: z
      .array(z.string().max(MAX_TAG_LENGTH))
      .max(MAX_TAGS)
      .optional()
      // Blank and repeated tags are dropped here, so the route only looks
      // up the user's existing tags when a real one was sent.
      .transform((tags) => normalizeTags(tags)),
    dato_valor: z.number().optional().nullable(),
    dato_unidad: z
      .string()
      .trim()
      .min(1)
      .max(MAX_DATO_UNIDAD_LENGTH)
      .optional()
      .nullable(),
  })
  .refine(
    (data) =>
      ((data.dato_valor ?? null) === null) ===
      ((data.dato_unidad ?? null) === null),
    {
      error: DATO_PAIR_MESSAGE,
      path: ['dato_valor'],
    },
  )
  .transform((data) => ({
    ...data,
    cantidad: applyJoyntlandaSplit(data),
  }));

export type CreateEntryInput = z.infer<typeof CreateEntrySchema>;

/**
 * Schema for batch creating multiple entries.
 */
export const BatchCreateEntrySchema = z.object({
  entries: z
    .array(CreateEntrySchema)
    .min(1, 'At least one entry is required')
    .max(100, 'Maximum 100 entries per batch'),
});

export const CreateApiKeySchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255),
  /** A key for an agent, which opens only `/api/v1/agent`. */
  agente: z.boolean().optional(),
});
