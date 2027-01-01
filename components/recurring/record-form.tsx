'use client';

import { AlertCircle } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { bringIntoView } from '@/components/bring-into-view';
import { Field, FieldNote } from '@/components/recurring/field';
import { RhythmFields } from '@/components/recurring/rhythm-fields';
import type { PaymentFormData } from '@/components/recurring/types';
import { formProblems, ownPart } from '@/components/recurring/utils';
import { moveWithArrows } from '@/components/shortcuts/move-with-arrows';
import { GoLink } from '@/components/shortcuts/page-change';
import { SaveHint } from '@/components/shortcuts/save-hint';
import { TagInput } from '@/components/tag-input';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { euroInput, INVALID_AMOUNT, readEuros } from '@/lib/entries/amount';
import { cn, formatCurrency } from '@/lib/utils';
import type { PaymentRecord } from '@/types/recurring';

interface RecordFormProps {
  formData: PaymentFormData;
  /** The payment as it is stored. Null: a new one. */
  payment: PaymentRecord | null;
  /** "Se repite": another payment with this name and kind. */
  namesake?: PaymentRecord;
  loading: boolean;
  /** Why the last save failed. */
  error: string | null;
  onChange: (next: PaymentFormData) => void;
  onCancel: () => void;
  /** Called only when nothing is missing and every field can be read. */
  onSubmit: () => void;
}

const transactionOptions: PaymentRecord['accion'][] = [
  'Gasto',
  'Ingreso',
  'Inversión',
];

/** An amount in euros, which says so when a save could not read it. */
function EuroField({
  id,
  value,
  onChange,
  error,
  placeholder,
  ref,
}: {
  id: string;
  value: number | string;
  onChange: (value: string) => void;
  /** Why it could not be saved. */
  error?: string;
  placeholder: string;
  ref: React.Ref<HTMLInputElement>;
}) {
  return (
    <>
      <div className="relative">
        <Input
          {...euroInput(value, onChange)}
          ref={ref}
          id={id}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-error`}
          className="num pr-8"
        />
        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[15px] text-faint">
          €
        </span>
      </div>
      {error && (
        <p
          id={`${id}-error`}
          className="px-1 text-[13px] font-medium text-negative"
        >
          {error}
        </p>
      )}
    </>
  );
}

/** What the server refused. In a low window the end of the form is out of sight. */
function FormError({ message }: { message: string }) {
  return (
    <p
      ref={bringIntoView}
      role="alert"
      className="flex items-start gap-2 rounded-[14px] border border-negative/30 bg-negative/10 px-4 py-3 text-[13px] font-medium text-negative"
    >
      <AlertCircle className="mt-px h-4 w-4 shrink-0" />
      {message}
    </p>
  );
}

/** On/off switch, named by the `<label htmlFor={id}>` around it. */
function Switch({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <span className="relative inline-flex">
      <input
        id={id}
        type="checkbox"
        role="switch"
        tabIndex={0} // Safari skips a switch without it.
        checked={checked}
        aria-checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span className="h-[31px] w-[51px] rounded-full bg-surface-4 transition-colors peer-checked:bg-positive peer-focus-visible:ring-2 peer-focus-visible:ring-ring" />
      <span className="absolute left-[2px] top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
    </span>
  );
}

export function RecordForm({
  formData,
  payment,
  namesake,
  loading,
  error,
  onChange,
  onCancel,
  onSubmit,
}: RecordFormProps) {
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const categoryRef = useRef<HTMLButtonElement>(null);
  const everyRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const otherDateRef = useRef<HTMLInputElement>(null);
  const endsRef = useRef<HTMLInputElement>(null);
  const planTotalRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const isEditing = payment !== null;
  const [tried, setTried] = useState(false);
  // Categories come from the shared `categories` table, the same source the
  // /records form uses, so a category is never missing from one screen but
  // present on the other.
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);

  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const response = await fetch('/api/options');
        if (response.ok) {
          const data = await response.json();
          setCategoryOptions(data.tipo ?? []);
          setTagOptions(data.tags ?? []);
        }
      } catch (cause) {
        console.error('Failed to fetch category options:', cause);
      } finally {
        setOptionsLoading(false);
      }
    };

    void fetchOptions();
  }, []);

  const importe = readEuros(formData.importe);
  const planTotal = formData.cuenta_pagos ? readEuros(formData.plan_total) : 0;
  const problems = formProblems(formData, payment);
  const half = ownPart(formData);
  const renamed =
    payment?.cuenta_pagos === true &&
    formData.cuenta_pagos &&
    formData.name.trim() !== payment.name.trim();

  const submit = () => {
    setTried(true);
    const nameless = formData.name.trim() === '';
    const uncategorised = formData.tipo.trim() === '';
    // In the order of the form.
    const toCorrect = [
      { ref: nameRef, wrong: nameless },
      { ref: amountRef, wrong: !importe || problems.importe },
      { ref: categoryRef, wrong: uncategorised || problems.tipo },
      { ref: everyRef, wrong: problems.every_n },
      { ref: dateRef, wrong: problems.dates[0] },
      { ref: otherDateRef, wrong: problems.dates[1] },
      { ref: endsRef, wrong: problems.ends_on },
      { ref: planTotalRef, wrong: Number.isNaN(planTotal) },
    ].find(({ wrong }) => Boolean(wrong));
    if (!toCorrect) {
      onSubmit();
      return;
    }
    toCorrect.ref.current?.focus();
    if (nameless || importe === 0 || uncategorised) {
      toast({
        title: 'Datos incompletos',
        description:
          'Completa nombre, acción, categoría y monto para crear el registro.',
        variant: 'destructive',
      });
    }
  };

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h2 className="pr-10 text-[22px] font-semibold tracking-[-0.03em]">
        {isEditing ? 'Editar registro recurrente' : 'Crear registro recurrente'}
      </h2>

      <div
        role="radiogroup"
        aria-label="Tipo de transacción"
        tabIndex={-1}
        onKeyDown={(event) => moveWithArrows(event, { pick: true })}
        className="grid grid-cols-3 gap-1 rounded-[14px] bg-surface-2 p-1"
      >
        {transactionOptions.map((option) => {
          const active = formData.accion === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange({ ...formData, accion: option })}
              className={cn(
                'h-10 rounded-[10px] text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                active
                  ? 'bg-surface-4 text-foreground shadow-sm'
                  : 'text-subtle hover:text-foreground',
              )}
            >
              {option}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Nombre" htmlFor={`${id}-name`} className="col-span-2">
          <Input
            ref={nameRef}
            id={`${id}-name`}
            data-first-field
            maxLength={255}
            value={formData.name}
            onChange={(e) => onChange({ ...formData, name: e.target.value })}
            placeholder="Ej: Alquiler"
          />
          {renamed && (
            <FieldNote>
              Los pagos de antes de 2027 se cuentan por el nombre. Con otro
              nombre dejan de contar.
            </FieldNote>
          )}
          {namesake && (
            <FieldNote>
              Ya hay un pago que se llama{' '}
              <GoLink
                href={`/recurring/all?pago=${namesake.id}`}
                className="rounded-sm font-medium text-foreground underline decoration-faint underline-offset-4 transition-colors hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                «{namesake.name}»
              </GoLink>
              .
            </FieldNote>
          )}
        </Field>

        <Field label="Importe" htmlFor={`${id}-amount`}>
          <EuroField
            ref={amountRef}
            id={`${id}-amount`}
            value={formData.importe}
            onChange={(value) => onChange({ ...formData, importe: value })}
            error={
              tried
                ? Number.isNaN(importe)
                  ? INVALID_AMOUNT
                  : problems.importe
                : undefined
            }
            placeholder="0,00"
          />
          {half !== null && (
            <FieldNote>Tu parte: {formatCurrency(half)}</FieldNote>
          )}
        </Field>

        <Field
          label="Categoría"
          errorId={`${id}-tipo-error`}
          error={tried ? problems.tipo : undefined}
        >
          <Combobox
            aria-invalid={tried && problems.tipo !== undefined}
            aria-describedby={`${id}-tipo-error`}
            ref={categoryRef}
            options={categoryOptions}
            value={formData.tipo}
            onChange={(value) => onChange({ ...formData, tipo: value })}
            placeholder="Seleccionar categoría"
            loading={optionsLoading}
          />
        </Field>

        <RhythmFields
          formData={formData}
          payment={payment}
          onChange={onChange}
          problems={tried ? problems : null}
          everyRef={everyRef}
          dateRefs={[dateRef, otherDateRef]}
          endsRef={endsRef}
        />

        <Field label="Plataforma de pago" htmlFor={`${id}-platform`}>
          <Input
            id={`${id}-platform`}
            maxLength={50}
            value={
              formData.plataforma_pago === 'any' ? '' : formData.plataforma_pago
            }
            onChange={(e) =>
              onChange({
                ...formData,
                plataforma_pago: e.target.value || 'any',
              })
            }
            placeholder="Tarjeta, transferencia"
          />
        </Field>

        <Field label="Quién" htmlFor={`${id}-quien`}>
          <Input
            id={`${id}-quien`}
            maxLength={255}
            value={formData.quien}
            onChange={(e) => onChange({ ...formData, quien: e.target.value })}
            placeholder="Yo"
          />
        </Field>

        <Field label="Comercio" htmlFor={`${id}-d2`} className="col-span-2">
          <Input
            id={`${id}-d2`}
            maxLength={255}
            value={formData.detalle2}
            onChange={(e) =>
              onChange({ ...formData, detalle2: e.target.value })
            }
            placeholder="Ej: Empresa S.A."
          />
        </Field>

        <Field label="Nota" htmlFor={`${id}-d1`} className="col-span-2">
          <Input
            id={`${id}-d1`}
            maxLength={255}
            value={formData.detalle1}
            onChange={(e) =>
              onChange({ ...formData, detalle1: e.target.value })
            }
            placeholder="Opcional"
          />
        </Field>

        <Field label="Etiquetas" htmlFor={`${id}-tags`} className="col-span-2">
          <TagInput
            id={`${id}-tags`}
            value={formData.tags}
            suggestions={tagOptions}
            onChange={(tags) => onChange({ ...formData, tags })}
          />
        </Field>
      </div>

      <div className="space-y-3">
        <label
          htmlFor={`${id}-cuenta-pagos`}
          className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-[14px] bg-surface-2 px-4"
        >
          <span>
            <span className="block text-[15px] font-medium">Contar pagos</span>
            <span className="block text-[12px] text-faint">
              Numera cada pago y suma lo que llevas pagado
            </span>
          </span>
          <Switch
            id={`${id}-cuenta-pagos`}
            checked={formData.cuenta_pagos}
            onChange={(checked) =>
              onChange({ ...formData, cuenta_pagos: checked })
            }
          />
        </label>

        {formData.cuenta_pagos && (
          <Field label="Total del plan" htmlFor={`${id}-plan-total`}>
            <EuroField
              ref={planTotalRef}
              id={`${id}-plan-total`}
              value={formData.plan_total}
              onChange={(value) => onChange({ ...formData, plan_total: value })}
              error={
                tried && Number.isNaN(planTotal) ? INVALID_AMOUNT : undefined
              }
              placeholder="Opcional"
            />
          </Field>
        )}
      </div>

      <label
        htmlFor={`${id}-active`}
        className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-[14px] bg-surface-2 px-4"
      >
        <span>
          <span className="block text-[15px] font-medium">Activo</span>
          <span className="block text-[12px] text-faint">
            Un pago pausado no viene en Mes
          </span>
        </span>
        <Switch
          id={`${id}-active`}
          checked={formData.active}
          onChange={(checked) => onChange({ ...formData, active: checked })}
        />
      </label>

      {error && <FormError message={error} />}

      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={loading}
        >
          Cancelar
        </Button>
        <Button type="submit" data-shortcut="save" disabled={loading}>
          {isEditing ? 'Guardar cambios' : 'Añadir registro'}
          {!loading && <SaveHint />}
        </Button>
      </div>
    </form>
  );
}
