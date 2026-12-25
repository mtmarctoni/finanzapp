'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { type RecurringFormData } from '@/components/recurring/types';
import { moveWithArrows } from '@/components/shortcuts/move-with-arrows';
import { SaveHint } from '@/components/shortcuts/save-hint';
import { TagInput } from '@/components/tag-input';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { euroInput, INVALID_AMOUNT, readEuros } from '@/lib/entries/amount';
import { cn } from '@/lib/utils';
import { type RecurringRecord } from '@/types/finance';

interface RecordFormProps {
  formData: RecurringFormData;
  loading: boolean;
  isEditing: boolean;
  onChange: (next: RecurringFormData) => void;
  onCancel: () => void;
  onSubmit: () => void;
}

const transactionOptions: RecurringRecord['accion'][] = [
  'Gasto',
  'Ingreso',
  'Inversión',
];

function Field({
  label,
  htmlFor,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label
        htmlFor={htmlFor}
        className="block px-1 text-[13px] font-medium text-subtle"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

/** An amount in euros, which says so when a save could not read it. */
function EuroField({
  id,
  value,
  onChange,
  unreadable,
  placeholder,
  ref,
}: {
  id: string;
  value: number | string;
  onChange: (value: string) => void;
  unreadable: boolean;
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
          aria-invalid={unreadable}
          aria-describedby={`${id}-error`}
          className="num pr-8"
        />
        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[15px] text-faint">
          €
        </span>
      </div>
      {unreadable && (
        <p
          id={`${id}-error`}
          className="px-1 text-[13px] font-medium text-negative"
        >
          {INVALID_AMOUNT}
        </p>
      )}
    </>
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
  loading,
  isEditing,
  onChange,
  onCancel,
  onSubmit,
}: RecordFormProps) {
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const categoryRef = useRef<HTMLButtonElement>(null);
  const planTotalRef = useRef<HTMLInputElement>(null);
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
      } catch (error) {
        console.error('Failed to fetch category options:', error);
      } finally {
        setOptionsLoading(false);
      }
    };

    void fetchOptions();
  }, []);

  const amount = readEuros(formData.amount);
  const planTotal = formData.cuenta_pagos ? readEuros(formData.plan_total) : 0;

  const focusMissingField = () => {
    if (!formData.name) nameRef.current?.focus();
    else if (!amount) amountRef.current?.focus();
    else if (!formData.tipo) categoryRef.current?.focus();
    else if (Number.isNaN(planTotal)) planTotalRef.current?.focus();
  };

  const typeStop = formData.accion || transactionOptions[0];

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (!Number.isNaN(amount + planTotal)) onSubmit();
        focusMissingField();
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
              tabIndex={option === typeStop ? 0 : -1}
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
            value={formData.name}
            onChange={(e) => onChange({ ...formData, name: e.target.value })}
            placeholder="Ej: Alquiler"
          />
        </Field>

        <Field label="Importe" htmlFor={`${id}-amount`}>
          <EuroField
            ref={amountRef}
            id={`${id}-amount`}
            value={formData.amount}
            onChange={(value) => onChange({ ...formData, amount: value })}
            unreadable={tried && Number.isNaN(amount)}
            placeholder="0,00"
          />
        </Field>

        <Field label="Categoría">
          <Combobox
            ref={categoryRef}
            options={categoryOptions}
            value={formData.tipo}
            onChange={(value) => onChange({ ...formData, tipo: value })}
            placeholder="Seleccionar categoría"
            loading={optionsLoading}
          />
        </Field>

        <Field label="Frecuencia">
          <Select
            value={formData.frequency}
            onValueChange={(value) =>
              onChange({
                ...formData,
                frequency: value as RecurringRecord['frequency'],
              })
            }
          >
            <SelectTrigger aria-label="Frecuencia">
              <SelectValue placeholder="Frecuencia" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly">Mensual</SelectItem>
              <SelectItem value="weekly">Semanal</SelectItem>
              <SelectItem value="biweekly">Cada 2 semanas</SelectItem>
              <SelectItem value="yearly">Anual</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Field label="Día del mes">
          <Select
            value={formData.dia.toString()}
            onValueChange={(value) =>
              onChange({ ...formData, dia: parseInt(value, 10) })
            }
          >
            <SelectTrigger aria-label="Día del mes">
              <SelectValue placeholder="Día" />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 31 }, (_, index) => index + 1).map(
                (day) => (
                  <SelectItem key={day} value={day.toString()}>
                    {day}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Plataforma de pago" htmlFor={`${id}-platform`}>
          <Input
            id={`${id}-platform`}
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
            value={formData.quien}
            onChange={(e) => onChange({ ...formData, quien: e.target.value })}
            placeholder="Yo"
          />
        </Field>

        <Field label="Comercio" htmlFor={`${id}-d2`} className="col-span-2">
          <Input
            id={`${id}-d2`}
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
              Numera cada entrada con este nombre y el mismo tipo, generada o
              añadida a mano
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
              unreadable={tried && Number.isNaN(planTotal)}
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
            Los pausados no generan movimientos
          </span>
        </span>
        <Switch
          id={`${id}-active`}
          checked={formData.active}
          onChange={(checked) => onChange({ ...formData, active: checked })}
        />
      </label>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={loading}
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          data-shortcut="save"
          tabIndex={0}
          disabled={loading}
        >
          {isEditing ? 'Guardar cambios' : 'Añadir registro'}
          {!loading && <SaveHint />}
        </Button>
      </div>
    </form>
  );
}
