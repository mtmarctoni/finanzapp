'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useId } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { daySchema, formTimeZone } from '@/components/entry-date';
import { SaveHint } from '@/components/shortcuts/save-hint';
import { Button } from '@/components/ui/button';
import { DialogDescription } from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useNow } from '@/hooks/use-now';
import { createSafeboxMovement, SafeboxRequestError } from '@/lib/safebox-data';
import { billsTotal, NO_BILLS } from '@/lib/safebox/bills';
import { cn } from '@/lib/utils';
import type { Bills, SafeboxRow } from '@/types/finance';

import { BillsInput } from './bills-input';
import {
  countsOn,
  dayOf,
  defaultGap,
  gapLabels,
  movementInstant,
  nextCount,
} from './movement-date';
import { SaveError } from './save-error';
import { dayText } from './words';

const COPY = {
  deposit: {
    description:
      'Guardar efectivo en la caja no es un ingreso: el dinero ya era tuyo. Solo cambia de sitio.',
    note: 'P. ej. del cajero',
    submit: 'Guardar ingreso',
  },
  withdrawal: {
    description:
      'Sacar efectivo de la caja no es un gasto: registra el gasto más adelante cuando lo uses.',
    note: 'P. ej. a la cartera',
    submit: 'Guardar retirada',
  },
};

const formSchema = z.object({
  bills: z
    .custom<Bills>()
    .refine((bills) => billsTotal(bills) > 0, 'Elige al menos un billete'),
  day: daySchema.refine(
    (day) => day <= dayOf(new Date(), formTimeZone()),
    'La fecha no puede ser futura',
  ),
  /** What the person answered, and about which counts. */
  gap: z.object({ about: z.string(), index: z.number() }).optional(),
  note: z.string().trim().max(255, 'Máximo 255 caracteres'),
});

/** Cash put in or taken out: the bills, the day and a note. */
export function SafeboxMovementForm({
  id,
  mode,
  rows,
  onSaved,
  onClose,
}: {
  /** Of the row that this form saves. */
  id: string;
  mode: keyof typeof COPY;
  rows: SafeboxRow[];
  onSaved: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const copy = COPY[mode];
  const now = useNow();
  const zone = formTimeZone();
  const today = dayOf(now, zone);
  const questionId = useId();

  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { bills: NO_BILLS, day: today, note: '' },
  });
  const { errors, isSubmitting, isSubmitSuccessful } = form.formState;

  const [day, answer] = useWatch({
    control: form.control,
    name: ['day', 'gap'],
  });
  const counts = countsOn(day, rows, zone);
  // When one more count comes, the old answer would mean something else.
  const about = counts.map((count) => count.id).join();
  const gap = answer?.about === about ? answer.index : defaultGap(counts);
  const next =
    gap !== null && daySchema.safeParse(day).success
      ? nextCount(movementInstant(day, gap, counts, now, zone), rows)
      : null;

  const save = form.handleSubmit(async ({ bills, note }) => {
    if (gap === null) {
      form.setError(
        'gap',
        { message: 'Elige si fue antes o después del recuento' },
        { shouldFocus: true },
      );
      return;
    }
    try {
      await createSafeboxMovement({
        id,
        movementType: mode,
        bills,
        note: note || null,
        movementDate: movementInstant(day, gap, counts, new Date(), zone),
      });
    } catch (error) {
      form.setError('root', {
        message:
          error instanceof SafeboxRequestError
            ? error.message
            : 'No se pudo guardar el movimiento.',
      });
      return;
    }
    onSaved();
    onClose();
  });

  return (
    <Form {...form}>
      <DialogDescription className="text-[13px] leading-snug text-subtle">
        {copy.description}
      </DialogDescription>
      <form onSubmit={save} noValidate className="mt-4 space-y-4">
        <FormField
          control={form.control}
          name="bills"
          render={({ field }) => (
            <FormItem>
              <BillsInput
                value={field.value}
                onChange={field.onChange}
                firstRef={field.ref}
              />
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
          <FormField
            control={form.control}
            name="day"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Fecha</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="date"
                    max={today}
                    onChange={(event) => {
                      field.onChange(event);
                      form.setValue('gap', undefined);
                      form.clearErrors('gap');
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="note"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Nota (opcional)</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    placeholder={copy.note}
                    maxLength={255}
                    autoComplete="off"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {counts.length > 0 && (
          <FormField
            control={form.control}
            name="gap"
            render={({ field }) => (
              <FormItem>
                <p id={questionId} className="text-[13px] font-medium">
                  Ese día contaste la caja. ¿Fue antes o después?
                </p>
                <FormControl>
                  <div
                    role="radiogroup"
                    aria-labelledby={questionId}
                    className="grid gap-1 rounded-[24px] bg-surface-2 p-1 text-[13px] font-semibold"
                  >
                    {gapLabels(counts, zone).map((label, index) => (
                      <label
                        key={label}
                        className={cn(
                          'flex h-10 cursor-pointer items-center rounded-full px-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                          gap === index
                            ? 'bg-foreground text-background'
                            : 'bg-surface-3 hover:bg-surface-4',
                        )}
                      >
                        <input
                          ref={index === 0 ? field.ref : undefined}
                          type="radio"
                          name={field.name}
                          checked={gap === index}
                          onChange={() => field.onChange({ about, index })}
                          tabIndex={0} // Safari skips it without this.
                          className="sr-only"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {next && (
          <p className="text-[13px] leading-snug text-subtle">
            Va antes del recuento del {dayText(next.movementDate, now, zone)},
            así que no cambia lo que hay ahora.
          </p>
        )}

        {errors.root?.message && <SaveError message={errors.root.message} />}

        <div className="flex justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            data-shortcut="save"
            // Also off after the save, while the window closes.
            disabled={isSubmitting || isSubmitSuccessful}
          >
            {isSubmitting ? 'Guardando…' : copy.submit}
            {!isSubmitting && <SaveHint />}
          </Button>
        </div>
      </form>
    </Form>
  );
}
