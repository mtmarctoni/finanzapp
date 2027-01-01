'use client';

import { useId } from 'react';

import { Field, FieldNote } from '@/components/recurring/field';
import type { PaymentFormData, Repeat } from '@/components/recurring/types';
import {
  comingWords,
  needsDay31,
  type FormProblems,
} from '@/components/recurring/utils';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { Unit } from '@/lib/recurring/rhythm';
import { longDay } from '@/lib/recurring/words';
import type { PaymentRecord } from '@/types/recurring';

const DATE_LABELS = ['Próximo pago', 'Y el otro'];

interface RhythmFieldsProps {
  formData: PaymentFormData;
  /** Null: a new payment. */
  payment: PaymentRecord | null;
  onChange: (next: PaymentFormData) => void;
  /** Filled after a save that could not be sent. */
  problems: FormProblems | null;
  everyRef: React.Ref<HTMLInputElement>;
  dateRefs: readonly React.Ref<HTMLInputElement>[];
  endsRef: React.Ref<HTMLInputElement>;
}

/** When a payment comes: "Se repite", its dates, and the days that follow. */
export function RhythmFields({
  formData,
  payment,
  onChange,
  problems,
  everyRef,
  dateRefs,
  endsRef,
}: RhythmFieldsProps) {
  const id = useId();
  const coming = comingWords(formData, payment);
  const dates =
    formData.repeat === 'twice' ? formData.dates : [formData.dates[0]];

  const changeDate = (index: number, value: string) => {
    const [first, second] = formData.dates;
    onChange({
      ...formData,
      dates:
        index === 0
          ? [{ ...first, value }, second]
          : [first, { ...second, value }],
    });
  };

  return (
    <>
      <Field label="Se repite">
        <Select
          value={formData.repeat}
          onValueChange={(value) =>
            onChange({
              ...formData,
              repeat: value as Repeat,
              ...(value === 'other' ? { every_n: '2', unit: 'week' } : {}),
            })
          }
        >
          <SelectTrigger aria-label="Se repite">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="month">Cada mes</SelectItem>
            <SelectItem value="twice">2 veces al mes</SelectItem>
            <SelectItem value="year">Cada año</SelectItem>
            <SelectItem value="other">Otro…</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="Termina (opcional)"
        htmlFor={`${id}-ends`}
        errorId={`${id}-ends-error`}
        error={problems?.ends_on}
      >
        <Input
          ref={endsRef}
          id={`${id}-ends`}
          type="date"
          max="9999-12-31"
          value={formData.ends_on}
          onChange={(e) => onChange({ ...formData, ends_on: e.target.value })}
          aria-invalid={Boolean(problems?.ends_on)}
          aria-describedby={`${id}-ends-error`}
        />
      </Field>

      {formData.repeat === 'other' && (
        <Field
          label="Cada"
          errorId={`${id}-every-error`}
          error={problems?.every_n}
          className="col-span-2"
        >
          <div className="flex gap-3">
            <Input
              ref={everyRef}
              aria-label="Cada cuántas semanas o meses"
              inputMode="numeric"
              autoComplete="off"
              maxLength={2}
              value={formData.every_n}
              onChange={(e) =>
                onChange({
                  ...formData,
                  every_n: e.target.value.replace(/\D/g, ''),
                })
              }
              aria-invalid={Boolean(problems?.every_n)}
              aria-describedby={`${id}-every-error`}
              className="num w-20"
            />
            <Select
              value={formData.unit}
              onValueChange={(value) =>
                onChange({ ...formData, unit: value as Unit })
              }
            >
              <SelectTrigger aria-label="Semanas o meses" className="flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="week">semanas</SelectItem>
                <SelectItem value="month">meses</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </Field>
      )}

      {/* Its own rows: the next field never stands beside a date. */}
      <div className="col-span-2 space-y-1">
        <div className="grid grid-cols-2 gap-3">
          {dates.map((date, index) => (
            <Field
              key={DATE_LABELS[index]}
              label={DATE_LABELS[index]}
              htmlFor={`${id}-date-${index}`}
              errorId={`${id}-date-${index}-error`}
              error={problems?.dates[index]}
            >
              <Input
                ref={dateRefs[index]}
                id={`${id}-date-${index}`}
                type="date"
                max="9999-12-31"
                value={date.value}
                onChange={(e) => changeDate(index, e.target.value)}
                aria-invalid={Boolean(problems?.dates[index])}
                aria-describedby={`${id}-date-${index}-error`}
              />
              {needsDay31(formData, payment, index) && (
                <FieldNote>
                  Para el último día de cada mes, elige un día 31.
                </FieldNote>
              )}
            </Field>
          ))}
        </div>
        {coming && <FieldNote>{coming}</FieldNote>}
        {payment?.saved_until && (
          <FieldNote>
            Guardado hasta el {longDay(payment.saved_until)}
          </FieldNote>
        )}
      </div>
    </>
  );
}
