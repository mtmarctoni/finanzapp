'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Loader2,
  Plus,
  ReceiptText,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { z } from 'zod';

import { buildReceiptProvenance } from '@/components/ai/receiptSubmitContext';
import {
  entryDateFields,
  formTimeZone,
  localFields,
  savedInstant,
} from '@/components/entry-date';
import { isTouchScreen } from '@/components/shortcuts/first-field';
import { moveWithArrows } from '@/components/shortcuts/move-with-arrows';
import { SaveHint } from '@/components/shortcuts/save-hint';
import { TagInput } from '@/components/tag-input';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { refreshPendingCaptures } from '@/hooks/use-pending-captures';
import { createEntry, updateEntry } from '@/lib/actions';
import type { Entry, ReceiptReviewReason } from '@/lib/definitions';
import { formatDato, parseDato } from '@/lib/entries/dato';
import { logger } from '@/lib/logger';
import {
  cn,
  formatCurrency,
  halfOf,
  shouldSplitTransaction,
} from '@/lib/utils';

const formSchema = z
  .object({
    fecha: z.string().min(1, { message: 'La fecha es requerida' }),
    hora: z.coerce
      .number()
      .min(0)
      .max(23, { message: 'La hora debe estar entre 0 y 23' }),
    minuto: z.coerce
      .number()
      .min(0)
      .max(59, { message: 'El minuto debe estar entre 0 y 59' }),
    tipo: z.string().min(1, { message: 'El tipo es requerido' }),
    accion: z.string().min(1, { message: 'La acción es requerida' }),
    que: z.string().min(1, { message: "El campo 'Qué' es requerido" }),
    plataforma_pago: z
      .string()
      .min(1, { message: 'La plataforma de pago es requerida' }),
    cantidad: z.coerce
      .number()
      .min(0.01, { message: 'La cantidad debe ser mayor a 0' }),
    detalle1: z.string().optional(),
    detalle2: z
      .string()
      .max(255, {
        message: 'El comercio no puede superar los 255 caracteres',
      })
      .optional(),
    quien: z.string().min(1, { message: 'El pagador es requerido' }),
    tags: z.array(z.string()),
    /** The dato as typed: a comma or a dot decimal, read by `parseDato`. */
    dato_valor: z.string(),
    dato_unidad: z.string(),
  })
  .superRefine((values, ctx) => {
    const reading = readDato(values.dato_valor, values.dato_unidad);
    if (reading.kind === 'error') {
      ctx.addIssue({
        code: 'custom',
        // The cursor goes to this field. Every other error is about the unit.
        path: [
          reading.message === INVALID_NUMBER ? 'dato_valor' : 'dato_unidad',
        ],
        message: reading.message,
      });
    }
  });

type FinanceFormValues = z.infer<typeof formSchema>;

// Pre-filled data from AI parsing
interface ParsedData {
  fecha?: string;
  hora?: number;
  minuto?: number;
  tipo?: string;
  accion?: string;
  que?: string;
  plataforma_pago?: string;
  cantidad?: number;
  detalle1?: string;
  detalle2?: string;
  quien?: string;
  ai_text?: string;
  ai_provider?: string;
  ai_model?: string;
  ai_cost?: number;
  ai_paid?: boolean;
  // Receipt provenance, from `/new?rcpt=1`
  rcpt?: string;
  content_hash?: string;
  merchant_id?: string;
  confianza?: number;
  comercio?: string;
  /** Why the read needs a closer look; empty or absent when it does not. */
  needs_review?: ReceiptReviewReason[];
}

const REVIEW_TEXT: Record<ReceiptReviewReason, string> = {
  confianza: 'La IA no estaba segura del importe. Revísalo antes de guardar.',
  moneda:
    'El ticket no está en euros. Comprueba que la cantidad está en euros antes de guardar.',
  importes:
    'La IA ha leído dos importes en euros distintos. Comprueba que la cantidad es el total.',
};

interface FinanceFormProps {
  entry?: Entry;
  parsedData?: ParsedData;
  /** Where to go after saving. */
  returnTo?: string;
}

export function FinanceForm({
  entry,
  parsedData,
  returnTo = '/records',
}: FinanceFormProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const [tipoOptions, setTipoOptions] = useState<string[]>([]);
  const [queOptions, setQueOptions] = useState<string[]>([]);
  const [plataformaOptions, setPlataformaOptions] = useState<string[]>([]);
  const [quienOptions, setQuienOptions] = useState<string[]>([]);
  const [comercioOptions, setComercioOptions] = useState<string[]>([]);
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [unidadOptions, setUnidadOptions] = useState<string[]>([]);
  const [unidadByQue, setUnidadByQue] = useState<Record<string, string | null>>(
    {},
  );
  // Who revealed the dato: the entry being edited, the user, or the Qué's
  // hint. Only a hint-revealed, still empty dato follows a change of Qué.
  const [datoShownBy, setDatoShownByState] = useState<DatoShownBy>(() =>
    entryHasDato(entry) ? 'entry' : null,
  );
  // Mirrors the state for `followQueHint`, which also runs from the options
  // request started on mount.
  const datoShownByRef = useRef(datoShownBy);
  const setDatoShownBy = useCallback((next: DatoShownBy) => {
    datoShownByRef.current = next;
    setDatoShownByState(next);
  }, []);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Stays true: the old page is still on screen while the next one loads.
  const [saved, setSaved] = useState(false);
  // Resolved once per form session and used for both the fields shown and
  // the instant saved, so a zone change while the form is open (travel, a
  // manual change) cannot turn an untouched date into a different instant.
  const [timeZone] = useState(formTimeZone);

  // Build default values based on entry or parsedData
  const getDefaultValues = (): FinanceFormValues => {
    const now = new Date();

    if (entry) {
      // Use the existing date when editing
      return {
        ...entryDateFields(entry.fecha, timeZone),
        tipo: entry.tipo || '',
        accion: entry.accion || '',
        que: entry.que || '',
        plataforma_pago: entry.plataforma_pago || '',
        cantidad: shouldSplitTransaction(
          entry.plataforma_pago,
          entry.detalle1,
          entry.accion,
        )
          ? entry.cantidad * 2
          : entry.cantidad,
        detalle1: entry.detalle1 ?? '',
        detalle2: entry.detalle2 ?? '',
        quien: entry.quien || 'Yo',
        // An entry loaded before tags existed has none.
        tags: Array.isArray(entry.tags) ? entry.tags : [],
        ...(entryHasDato(entry)
          ? {
              dato_valor: datoInputText(entry.dato_valor),
              dato_unidad: entry.dato_unidad ?? '',
            }
          : NO_DATO),
      };
    }

    if (parsedData) {
      // Use AI-parsed data
      return {
        fecha: parsedData.fecha ?? localFields(now, timeZone).fecha,
        hora: parsedData.hora ?? localFields(now, timeZone).hora,
        minuto: parsedData.minuto ?? localFields(now, timeZone).minuto,
        tipo: parsedData.tipo ?? '',
        accion: parsedData.accion ?? '',
        que: parsedData.que ?? '',
        plataforma_pago: parsedData.plataforma_pago ?? '',
        // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- cantidad can be NaN (parseFloat of query params); || falls back to 0
        cantidad: parsedData.cantidad || 0,
        detalle1: parsedData.detalle1 ?? '',
        detalle2: parsedData.detalle2 ?? '',
        quien: parsedData.quien ?? 'Yo',
        tags: [],
        ...NO_DATO,
      };
    }

    // Default empty form
    return {
      ...localFields(now, timeZone),
      tipo: '',
      accion: '',
      que: '',
      plataforma_pago: '',
      cantidad: 0,
      detalle1: '',
      detalle2: '',
      quien: 'Yo',
      tags: [],
      ...NO_DATO,
    };
  };

  const form = useForm<FinanceFormValues>({
    resolver: zodResolver(formSchema) as unknown as Resolver<FinanceFormValues>,
    defaultValues: getDefaultValues(),
  });

  // Before the effect below: its `reset` forgets the fields until they render.
  useEffect(() => {
    if (!isTouchScreen()) form.setFocus('cantidad', { shouldSelect: true });
  }, [form]);

  // Update form when parsedData changes (in case it arrives after mount)
  useEffect(() => {
    if (parsedData && !entry) {
      const now = new Date();
      form.reset({
        fecha: parsedData.fecha ?? localFields(now, timeZone).fecha,
        hora: parsedData.hora ?? localFields(now, timeZone).hora,
        minuto: parsedData.minuto ?? localFields(now, timeZone).minuto,
        tipo: parsedData.tipo ?? '',
        accion: parsedData.accion ?? '',
        que: parsedData.que ?? '',
        plataforma_pago: parsedData.plataforma_pago ?? '',
        // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- cantidad can be NaN (parseFloat of query params); || falls back to 0
        cantidad: parsedData.cantidad || 0,
        detalle1: parsedData.detalle1 ?? '',
        detalle2: parsedData.detalle2 ?? '',
        quien: parsedData.quien ?? 'Yo',
        tags: [],
        ...NO_DATO,
      });
    }
  }, [parsedData, entry, form, timeZone]);

  // A Qué saved before with a unit offers the dato, unit prefilled. Only a
  // dato that a hint opened and no one has typed into follows the Qué; once
  // the user opened it or typed a value, it stays as it is.
  const followQueHint = useCallback(
    (nextQue: string, hints: Record<string, string | null>) => {
      const shownBy = datoShownByRef.current;
      if (shownBy === 'entry' || shownBy === 'user') return;
      if (form.getValues('dato_valor').trim()) return;
      const unidad = hints[nextQue.trim().toLowerCase()] ?? null;
      if (unidad) {
        form.setValue('dato_unidad', unidad);
        setDatoShownBy('hint');
      } else if (shownBy === 'hint') {
        form.setValue('dato_unidad', '');
        setDatoShownBy(null);
      }
    },
    [form, setDatoShownBy],
  );

  // Fetch dynamic options on mount
  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const response = await fetch('/api/options');
        if (response.ok) {
          const data = await response.json();
          setTipoOptions(data.tipo);
          setQueOptions(data.que);
          setPlataformaOptions(data.plataforma_pago);
          setQuienOptions(data.quien ?? ['Yo']);
          // An older cached response has none of these.
          setComercioOptions(data.comercio ?? []);
          setTagOptions(data.tags ?? []);
          setUnidadOptions(data.dato_unidad ?? []);
          const byQue = unidadHints(data.hints);
          setUnidadByQue(byQue);
          followQueHint(form.getValues('que'), byQue);
        }
      } catch (error) {
        console.error('Failed to fetch options:', error);
        // Keep empty arrays on error
      } finally {
        setOptionsLoading(false);
      }
    };

    void fetchOptions();
  }, [followQueHint, form]);

  const plataformaPago = useWatch({
    control: form.control,
    name: 'plataforma_pago',
  });
  const detalle1 = useWatch({ control: form.control, name: 'detalle1' });
  const accion = useWatch({ control: form.control, name: 'accion' });
  const minuto = useWatch({ control: form.control, name: 'minuto' });
  const datoValor = useWatch({ control: form.control, name: 'dato_valor' });
  const datoUnidad = useWatch({ control: form.control, name: 'dato_unidad' });

  const addDatoRef = useRef<HTMLButtonElement>(null);
  const showDato = () => setDatoShownBy('user');
  const hideDato = () => {
    form.setValue('dato_valor', '');
    form.setValue('dato_unidad', '');
    form.clearErrors(['dato_valor', 'dato_unidad']);
    // The pressed button goes away. `flushSync` puts "Añadir dato" back on the
    // page, so that it can take the cursor.
    flushSync(() => setDatoShownBy(null));
    addDatoRef.current?.focus();
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    // Combine date and time into a single ISO string. An edit that left the
    // date and time alone keeps the stored instant (see entry-date.ts).
    const {
      hora,
      minuto: submittedMinuto,
      dato_valor,
      dato_unidad,
      ...otherValues
    } = values;
    // Both dato fields always go together: an update that sent only one
    // would clear the stored dato. The schema has already rejected a dato
    // that does not read.
    const reading = readDato(dato_valor, dato_unidad);
    const formattedValues = {
      ...otherValues,
      ...(reading.kind === 'ok'
        ? reading.dato
        : { dato_valor: null, dato_unidad: null }),
      fecha: savedInstant(
        entry?.fecha,
        { fecha: values.fecha, hora, minuto: submittedMinuto },
        timeZone,
      ),
    };

    // For joyntlanda transactions, the entered cantidad is the total, so save half as my part
    if (
      shouldSplitTransaction(
        formattedValues.plataforma_pago,
        formattedValues.detalle1,
        formattedValues.accion,
      )
    ) {
      formattedValues.cantidad = halfOf(formattedValues.cantidad);
    }

    logger.info('FECHA:', formattedValues.fecha);

    setSaveError(null);

    if (!session?.user.id) {
      setSaveError('Tu sesión ha caducado. Vuelve a iniciar sesión.');
      return;
    }

    try {
      if (entry) {
        // Provenance is write-once at insert. `updateEntry` does not store
        // it (Task 11 leaves it untouched), and an edit months later is not a
        // statement about the receipt that produced the entry.
        await updateEntry(entry.id, formattedValues);
        // Saving a capture can confirm it; the badge must not wait for the
        // navigation throttle.
        void refreshPendingCaptures();
      } else {
        await createEntry({
          ...formattedValues,
          ...buildReceiptProvenance(parsedData),
        });
      }
    } catch (error) {
      logger.error('Failed to save entry:', error);
      setSaveError(
        'No se ha podido guardar. Revisa tu conexión e inténtalo otra vez.',
      );
      return;
    }
    setSaved(true);
    router.push(returnTo);
    router.refresh();
  }

  const split = shouldSplitTransaction(plataformaPago, detalle1, accion);
  // How the typed dato was read, or why it cannot be. A missing unit is
  // only flagged after a save attempt, not while the value is being typed.
  const datoReading = readDato(datoValor, datoUnidad);
  const datoError =
    datoReading.kind === 'error' &&
    (datoReading.message !== MISSING_UNIDAD || form.formState.isSubmitted)
      ? datoReading.message
      : null;
  const datoNote =
    datoError ?? (datoReading.kind === 'ok' ? `= ${datoReading.text}` : null);
  const isSubmitting = form.formState.isSubmitting;
  // The save button loses the cursor when it turns off. Without a cursor the
  // next letter typed would act on the page.
  const saveRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (saveError && !isSubmitting && document.activeElement === document.body)
      saveRef.current?.focus();
  }, [saveError, isSubmitting]);
  const isReceipt = parsedData?.rcpt === '1';
  const showProvenance =
    Boolean(parsedData?.ai_text) ||
    isReceipt ||
    Boolean(parsedData?.needs_review?.length);

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        noValidate
        className="space-y-5 md:space-y-6"
      >
        {showProvenance && parsedData && (
          <ProvenanceCard data={parsedData} isReceipt={isReceipt} />
        )}

        {/* Amount + movement: the one big number on this screen. */}
        <section className="pb-1 pt-2 md:rounded-[20px] md:border md:border-hairline md:bg-surface md:px-6 md:pb-6 md:pt-7">
          <FormField
            control={form.control}
            name="cantidad"
            render={({ field }) => {
              // The schema types it as a number, but while typing it holds
              // the raw string ("12."), and an entry from the API is a string.
              const raw = field.value as number | string;
              const shown = raw === 0 ? '' : String(raw).replace('.', ',');
              const amount = Number(String(field.value).replace(',', '.'));
              return (
                <FormItem className="space-y-0 text-center">
                  <FormLabel className="text-[13px] font-medium text-subtle">
                    {split ? 'Importe total' : 'Cantidad'}
                  </FormLabel>
                  <div className="group mt-3 flex flex-col items-center">
                    <div className="flex max-w-full items-baseline justify-center">
                      {/* The invisible twin sizes the input to its text, so
                          the number and the euro sign stay centred together. */}
                      <span className="display-num relative inline-block min-w-0 text-[52px] font-semibold md:text-[60px]">
                        <span aria-hidden className="invisible whitespace-pre">
                          {shown || '0'}
                        </span>
                        <FormControl>
                          <input
                            {...field}
                            value={shown}
                            onChange={(e) =>
                              field.onChange(sanitizeAmount(e.target.value))
                            }
                            type="text"
                            inputMode="decimal"
                            size={1}
                            autoComplete="off"
                            enterKeyHint="next"
                            placeholder="0"
                            className="absolute inset-0 w-full min-w-0 bg-transparent p-0 text-foreground caret-primary outline-none placeholder:text-faint"
                          />
                        </FormControl>
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          'display-num ml-1.5 text-[30px] font-medium md:text-[34px]',
                          shown ? 'text-subtle' : 'text-faint',
                        )}
                      >
                        €
                      </span>
                    </div>
                    <div className="mt-3 h-px w-24 bg-hairline-strong transition-colors group-focus-within:bg-subtle" />
                  </div>
                  {split && amount > 0 && (
                    <p className="mt-3 text-[13px] text-subtle">
                      Gasto compartido: se guardará tu mitad,{' '}
                      <span className="num font-semibold text-foreground">
                        {formatCurrency(amount / 2)}
                      </span>
                    </p>
                  )}
                  <FormMessage className="mt-2 text-[13px] text-negative" />
                </FormItem>
              );
            }}
          />

          <FormField
            control={form.control}
            name="accion"
            render={({ field }) => {
              const chosen = ACCIONES.findIndex((a) => a.value === field.value);
              const tabStop = Math.max(chosen, 0);
              return (
                <FormItem className="mx-auto mt-6 max-w-md space-y-0">
                  <div
                    role="radiogroup"
                    aria-label="Acción"
                    tabIndex={-1}
                    onKeyDown={(event) => moveWithArrows(event, { pick: true })}
                    className="grid h-11 grid-cols-3 rounded-[14px] bg-surface-2 p-[3px]"
                  >
                    {ACCIONES.map(({ value, icon: Icon }, index) => (
                      <button
                        key={value}
                        ref={index === tabStop ? field.ref : undefined}
                        type="button"
                        role="radio"
                        aria-checked={index === chosen}
                        tabIndex={index === tabStop ? 0 : -1}
                        onClick={() => field.onChange(value)}
                        className={cn(
                          'flex items-center justify-center gap-1.5 rounded-[11px] text-[14px] font-semibold tracking-[-0.01em] transition-colors',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                          index === chosen
                            ? 'bg-foreground text-background'
                            : 'text-subtle hover:text-foreground',
                        )}
                      >
                        <Icon className="h-4 w-4" strokeWidth={2.2} />
                        {value}
                      </button>
                    ))}
                  </div>
                  <FormMessage className="mt-2 text-center text-[13px] text-negative" />
                </FormItem>
              );
            }}
          />
        </section>

        {/* Details */}
        {/* The code follows the order on a computer, which is also the order
            of Tab. A phone shows Fecha and Hora before Quién. */}
        <section className="grid grid-cols-2 gap-x-3 gap-y-4 rounded-[20px] border border-hairline bg-surface p-4 md:gap-x-4 md:gap-y-5 md:p-6">
          <FormField
            control={form.control}
            name="que"
            render={({ field }) => (
              <FormItem
                className={cn(FIELD, 'col-span-2 md:order-1 md:col-span-1')}
              >
                <FormLabel className={LABEL}>Qué</FormLabel>
                <FormControl>
                  <Combobox
                    ref={field.ref}
                    options={queOptions}
                    value={field.value}
                    onChange={(value) => {
                      field.onChange(value);
                      followQueHint(value, unidadByQue);
                    }}
                    placeholder="Seleccionar qué..."
                    preferTyped
                    loading={optionsLoading}
                  />
                </FormControl>
                <FormMessage className={MESSAGE} />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="tipo"
            render={({ field }) => (
              <FormItem
                className={cn(FIELD, 'col-span-2 md:order-2 md:col-span-1')}
              >
                <FormLabel className={LABEL}>Categoría</FormLabel>
                <FormControl>
                  <Combobox
                    ref={field.ref}
                    options={tipoOptions}
                    value={field.value}
                    onChange={field.onChange}
                    placeholder="Seleccionar categoría..."
                    loading={optionsLoading}
                  />
                </FormControl>
                <FormMessage className={MESSAGE} />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="plataforma_pago"
            render={({ field }) => (
              <FormItem
                className={cn(FIELD, 'col-span-2 md:order-3 md:col-span-1')}
              >
                <FormLabel className={LABEL}>Plataforma de pago</FormLabel>
                <FormControl>
                  <Combobox
                    ref={field.ref}
                    options={plataformaOptions}
                    value={field.value}
                    onChange={field.onChange}
                    placeholder="Seleccionar plataforma..."
                    loading={optionsLoading}
                  />
                </FormControl>
                <FormMessage className={MESSAGE} />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="quien"
            render={({ field }) => (
              <FormItem
                className={cn(
                  FIELD,
                  'order-2 col-span-2 md:order-4 md:col-span-1',
                )}
              >
                <FormLabel className={LABEL}>Quién</FormLabel>
                <FormControl>
                  <Combobox
                    ref={field.ref}
                    options={quienOptions}
                    value={field.value}
                    onChange={field.onChange}
                    placeholder="Seleccionar quién pagó..."
                    loading={optionsLoading}
                  />
                </FormControl>
                <FormMessage className={MESSAGE} />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="fecha"
            render={({ field }) => (
              <FormItem className={cn(FIELD, 'order-1 col-span-1 md:order-5')}>
                <FormLabel className={LABEL}>Fecha</FormLabel>
                <FormControl>
                  <Input type="date" {...field} className={INPUT} />
                </FormControl>
                <FormMessage className={MESSAGE} />
              </FormItem>
            )}
          />

          {/* One time input for the two schema fields `hora` and `minuto`. */}
          <FormField
            control={form.control}
            name="hora"
            render={({ field }) => (
              <FormItem className={cn(FIELD, 'order-1 col-span-1 md:order-6')}>
                <FormLabel className={LABEL}>Hora</FormLabel>
                <FormControl>
                  <Input
                    type="time"
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={`${pad(field.value)}:${pad(minuto)}`}
                    onChange={(e) => {
                      // A cleared time input reports ''; keep the last time.
                      if (!e.target.value) return;
                      const [h, m] = e.target.value.split(':');
                      field.onChange(Number(h));
                      form.setValue('minuto', Number(m), {
                        shouldDirty: true,
                      });
                    }}
                    className={INPUT}
                  />
                </FormControl>
                <FormMessage className={MESSAGE} />
                {form.formState.errors.minuto && (
                  <p className={MESSAGE}>
                    {form.formState.errors.minuto.message}
                  </p>
                )}
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="detalle1"
            render={({ field }) => (
              <FormItem
                className={cn(
                  FIELD,
                  'order-3 col-span-2 md:order-7 md:col-span-1',
                )}
              >
                <FormLabel className={LABEL}>Nota</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    placeholder="Opcional"
                    autoComplete="off"
                    maxLength={255}
                    className={INPUT}
                  />
                </FormControl>
                <FormMessage className={MESSAGE} />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="detalle2"
            render={({ field }) => (
              <FormItem
                className={cn(
                  FIELD,
                  'order-3 col-span-2 md:order-8 md:col-span-1',
                )}
              >
                <FormLabel className={LABEL}>Comercio</FormLabel>
                <FormControl>
                  <Combobox
                    ref={field.ref}
                    options={comercioOptions}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    placeholder="Seleccionar comercio..."
                    preferTyped
                    loading={optionsLoading}
                  />
                </FormControl>
                <FormMessage className={MESSAGE} />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="tags"
            render={({ field }) => (
              <FormItem className={cn(FIELD, 'order-3 col-span-2 md:order-9')}>
                <FormLabel className={LABEL}>Etiquetas</FormLabel>
                <FormControl>
                  <TagInput
                    value={field.value}
                    onChange={field.onChange}
                    suggestions={tagOptions}
                  />
                </FormControl>
              </FormItem>
            )}
          />

          <div className="order-3 col-span-2 md:order-10">
            {datoShownBy ? (
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-x-3 gap-y-1.5">
                <FormField
                  control={form.control}
                  name="dato_valor"
                  // Without a value no unit is missing.
                  rules={{ deps: 'dato_unidad' }}
                  render={({ field }) => (
                    // `contents` puts the label, input and note on the
                    // grid. Spacing comes from the grid's row gap: a
                    // `space-y` margin would lift the input off the row.
                    <FormItem className="contents space-y-0">
                      <FormLabel
                        className={cn(LABEL, 'col-start-1 row-start-1')}
                      >
                        Dato
                      </FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the field appears after pressing add
                          autoFocus={datoShownBy === 'user' && !isTouchScreen()}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          enterKeyHint="next"
                          placeholder="0"
                          aria-invalid={Boolean(datoError)}
                          className={cn(INPUT, 'col-start-1 row-start-2')}
                        />
                      </FormControl>
                      {datoNote && (
                        <FormDescription
                          className={cn(
                            'col-span-3 row-start-3 mt-1.5 px-1 text-[12px]',
                            datoError
                              ? 'font-medium text-negative'
                              : 'text-subtle',
                          )}
                        >
                          {datoNote}
                        </FormDescription>
                      )}
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="dato_unidad"
                  render={({ field }) => (
                    <FormItem className="col-start-2 row-start-2">
                      <FormControl>
                        <Combobox
                          ref={field.ref}
                          options={unidadOptions}
                          value={field.value}
                          onChange={field.onChange}
                          placeholder="Unidad"
                          loading={optionsLoading}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <button
                  type="button"
                  aria-label="Quitar dato"
                  onClick={hideDato}
                  className="col-start-3 row-start-2 grid h-11 w-11 place-items-center rounded-xl text-subtle transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                ref={addDatoRef}
                type="button"
                onClick={showDato}
                className="-mx-1 inline-flex h-9 items-center gap-1.5 rounded-lg px-1 text-[13px] font-medium text-subtle transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="h-4 w-4" />
                Añadir dato
              </button>
            )}
          </div>
        </section>

        {saveError && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-[14px] border border-negative/30 bg-negative/10 px-4 py-3 text-[13px] font-medium text-negative"
          >
            <AlertCircle className="mt-px h-4 w-4 shrink-0" />
            {saveError}
          </p>
        )}

        {/* Room for the fixed action bar on mobile. */}
        <div aria-hidden className="h-6 md:hidden" />

        <div
          className={cn(
            'glass fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-[45] flex gap-3 border-t border-hairline px-4 py-3',
            'md:static md:z-auto md:justify-end md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none',
          )}
        >
          <Button
            type="button"
            variant="secondary"
            onClick={() => router.back()}
            className="h-12 px-5 md:h-11"
          >
            Cancelar
          </Button>
          <Button
            ref={saveRef}
            type="submit"
            data-shortcut="save"
            tabIndex={0}
            disabled={isSubmitting || saved}
            className="h-12 flex-1 text-[15px] md:h-11 md:flex-none md:px-8 md:text-sm"
          >
            {isSubmitting && <Loader2 className="animate-spin" />}
            {entry ? 'Actualizar' : 'Guardar'}
            {!isSubmitting && <SaveHint />}
          </Button>
        </div>
      </form>
    </Form>
  );
}

const FIELD = 'space-y-1.5';
const LABEL = 'text-[13px] font-medium text-subtle';
const MESSAGE = 'text-[13px] font-medium text-negative';
const INPUT = 'text-[15px] md:text-[15px]';

type DatoShownBy = 'entry' | 'user' | 'hint' | null;

const NO_DATO = { dato_valor: '', dato_unidad: '' };
const INVALID_NUMBER = 'Número no válido';
const MISSING_UNIDAD = 'Falta la unidad';

function entryHasDato(entry?: Entry) {
  return (
    entry?.dato_valor !== null &&
    entry?.dato_valor !== undefined &&
    Boolean(entry.dato_unidad)
  );
}

/**
 * The stored number as the user would type it: comma decimal, no grouping
 * ("365.573" -> "365,573"). Never `formatDato`, whose grouping a lone dot
 * would read back as a decimal.
 */
function datoInputText(valor: number | string | null) {
  const number = Number(valor);
  return Number.isFinite(number) ? String(number).replace('.', ',') : '';
}

/** Lower-cased Qué -> the unit it was last saved with, if any. */
function unidadHints(hints: unknown): Record<string, string | null> {
  const byQue = (
    hints as {
      byQue?: Record<string, { dato_unidad?: unknown } | undefined>;
    } | null
  )?.byQue;
  if (!byQue) return {};
  return Object.fromEntries(
    Object.entries(byQue).map(([que, hint]) => [
      que,
      typeof hint?.dato_unidad === 'string' ? hint.dato_unidad : null,
    ]),
  );
}

type DatoReading =
  | { kind: 'empty' }
  | {
      kind: 'ok';
      dato: { dato_valor: number; dato_unidad: string };
      text: string;
    }
  | { kind: 'error'; message: string };

/** Reads the dato inputs. No value typed is no dato, whatever the unit. */
function readDato(valor: string, unidad: string): DatoReading {
  if (!valor.trim()) return { kind: 'empty' };
  // Any non-blank unit tells whether the number itself reads.
  if (parseDato(valor, 'x') === null) {
    return { kind: 'error', message: INVALID_NUMBER };
  }
  if (!unidad.trim()) return { kind: 'error', message: MISSING_UNIDAD };
  try {
    const dato = parseDato(valor, unidad);
    if (!dato) return { kind: 'error', message: INVALID_NUMBER };
    const text = formatDato(dato.dato_valor, dato.dato_unidad) ?? '';
    return { kind: 'ok', dato, text };
  } catch (error) {
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

const ACCIONES = [
  { value: 'Gasto', icon: ArrowUpRight },
  { value: 'Ingreso', icon: ArrowDownLeft },
  { value: 'Inversión', icon: TrendingUp },
] as const;

/** "12,5" -> "12.5": one decimal separator, at most two decimals. */
function sanitizeAmount(raw: string) {
  const cleaned = raw.replace(/,/g, '.').replace(/[^\d.]/g, '');
  const [int = '', ...rest] = cleaned.split('.');
  if (rest.length === 0) return int.slice(0, 9);
  return `${int.slice(0, 9)}.${rest.join('').slice(0, 2)}`;
}

function pad(n: number | string | undefined) {
  const v = Number(n);
  return String(Number.isFinite(v) ? v : 0).padStart(2, '0');
}

function ProvenanceCard({
  data,
  isReceipt,
}: {
  data: ParsedData;
  isReceipt: boolean;
}) {
  const Icon = isReceipt ? ReceiptText : Sparkles;
  const model = [data.ai_provider, data.ai_model].filter(Boolean).join(' / ');
  const source = data.ai_text
    ? `“${data.ai_text}”`
    : isReceipt
      ? [
          data.comercio,
          data.confianza !== undefined
            ? `confianza ${Math.round(data.confianza * 100)}%`
            : undefined,
        ]
          .filter(Boolean)
          .join(' · ')
      : '';

  return (
    <section
      aria-label="Origen de los datos"
      className="rounded-[20px] border border-hairline bg-surface p-4"
    >
      <div className="flex gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-3 text-subtle">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[15px] font-semibold tracking-[-0.01em]">
              {isReceipt ? 'Leído de un recibo' : 'Leído por IA'}
            </p>
            {model && (
              <span className="truncate rounded-lg bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-subtle">
                {model}
              </span>
            )}
          </div>
          {source && (
            <p className="mt-0.5 line-clamp-3 break-words text-[13px] text-subtle">
              {source}
            </p>
          )}
          <p className="mt-1.5 text-[12px] text-faint">
            Revisa los datos antes de guardar
            {data.ai_paid && (
              <>
                {' · '}
                <span className="num">
                  coste ${data.ai_cost?.toFixed(4) ?? '0.0000'}
                </span>
              </>
            )}
          </p>
        </div>
      </div>
      {/* A read that needs a closer look is a different situation from a
          clean one: each reason gets its own line, flagged but not
          alarming, and says what to check. */}
      {data.needs_review?.map((reason) => (
        <p
          key={reason}
          role="status"
          className="mt-3 flex items-start gap-2 border-t border-hairline pt-3 text-[13px] font-medium text-foreground"
        >
          <AlertTriangle className="mt-px h-4 w-4 shrink-0 text-negative" />
          {REVIEW_TEXT[reason]}
        </p>
      ))}
    </section>
  );
}
