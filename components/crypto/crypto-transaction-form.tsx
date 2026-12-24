'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { PageHeader } from '@/components/page-header';
import { SaveHint } from '@/components/shortcuts/save-hint';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useNow } from '@/hooks/use-now';
import {
  createCryptoTransaction,
  updateCryptoTransaction,
  getCryptoOptions,
  getCryptoMarketPrices,
} from '@/lib/crypto-data';
import {
  evaluatePriceSanity,
  impliedTotalEur,
  unitPriceFromTotal,
} from '@/lib/crypto/price-input';
import type { CryptoTransaction, CryptoTransactionType } from '@/types/finance';

const TRANSACTION_TYPES = [
  'deposit',
  'withdrawal',
  'wallet_transfer',
  'exchange',
  'staking',
  'airdrop',
  'fee',
  'genesis',
] as const;

// Helper for optional number fields that properly handles empty strings
const optionalNumber = z
  .union([z.literal('').transform(() => null), z.coerce.number()])
  .nullable()
  .optional();

const formSchema = z.object({
  transactionDate: z.string().min(1, 'La fecha es requerida'),
  transactionType: z.enum(TRANSACTION_TYPES),
  cryptoSymbol: z.string().min(1, 'El símbolo de la cripto es requerido'),
  amount: z.coerce.number().positive('La cantidad debe ser mayor a 0'),
  priceAtTransaction: optionalNumber,
  toCryptoSymbol: z.string().optional().nullable(),
  toAmount: optionalNumber,
  fromWallet: z.string().optional().nullable(),
  toWallet: z.string().optional().nullable(),
  fee: z
    .union([z.literal('').transform(() => 0), z.coerce.number().min(0)])
    .optional(),
  feeCrypto: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  externalTxId: z.string().optional().nullable(),
});

type CryptoFormValues = z.infer<typeof formSchema>;

interface CryptoTransactionFormProps {
  transaction?: CryptoTransaction;
  /** 'page' for the /new and /edit routes, 'sheet' inside the page's sheet. */
  variant?: 'page' | 'sheet';
  /** Sheet only: called after a save (true) or on cancel (false). */
  onDone?: (saved: boolean) => void;
}

export function CryptoTransactionForm({
  transaction,
  variant = 'page',
  onDone,
}: CryptoTransactionFormProps) {
  const now = useNow();
  const router = useRouter();
  const { data: session } = useSession();
  const [cryptoSymbols, setCryptoSymbols] = useState<string[]>([]);
  const [wallets, setWallets] = useState<string[]>([]);
  const [transactionTypes, setTransactionTypes] = useState<
    { value: string; label: string }[]
  >([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Fetch options on mount
  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const data = await getCryptoOptions();
        setCryptoSymbols(data.cryptoSymbols);
        setWallets(data.wallets);
        setTransactionTypes(data.transactionTypes);
      } catch (error) {
        console.error('Failed to fetch options:', error);
      } finally {
        setOptionsLoading(false);
      }
    };
    void fetchOptions();
  }, []);

  const form = useForm<CryptoFormValues>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(formSchema) as any,
    defaultValues: transaction
      ? {
          transactionDate: new Date(transaction.transactionDate)
            .toISOString()
            .split('T')[0],
          transactionType: transaction.transactionType,
          cryptoSymbol: transaction.cryptoSymbol || '',
          amount: transaction.amount,
          priceAtTransaction: transaction.priceAtTransaction,
          toCryptoSymbol: transaction.toCryptoSymbol,
          toAmount: transaction.toAmount,
          fromWallet: transaction.fromWallet,
          toWallet: transaction.toWallet,
          fee: transaction.fee || 0,
          feeCrypto: transaction.feeCrypto,
          notes: transaction.notes,
          externalTxId: transaction.externalTxId,
        }
      : {
          transactionDate: now.toISOString().split('T')[0],
          transactionType: 'deposit' as CryptoTransactionType,
          cryptoSymbol: '',
          amount: 0,
          priceAtTransaction: null,
          toCryptoSymbol: null,
          toAmount: null,
          fromWallet: null,
          toWallet: null,
          fee: 0,
          feeCrypto: null,
          notes: null,
          externalTxId: null,
        },
  });

  const transactionType = useWatch({
    control: form.control,
    name: 'transactionType',
  });
  const cryptoSymbol = useWatch({
    control: form.control,
    name: 'cryptoSymbol',
  });
  const amountValue = useWatch({ control: form.control, name: 'amount' });
  const priceValue = useWatch({
    control: form.control,
    name: 'priceAtTransaction',
  });
  const dateValue = useWatch({
    control: form.control,
    name: 'transactionDate',
  });
  const showExchangeFields = transactionType === 'exchange';
  const showWalletFields = [
    'wallet_transfer',
    'exchange',
    'deposit',
    'withdrawal',
    'genesis',
  ].includes(transactionType);
  const showPriceField = ['deposit', 'withdrawal', 'genesis'].includes(
    transactionType,
  );

  const [marketPriceEur, setMarketPriceEur] = useState<number | null>(null);
  const [totalDraft, setTotalDraft] = useState('');
  const [isTotalFocused, setIsTotalFocused] = useState(false);

  useEffect(() => {
    if (!showPriceField || !cryptoSymbol) return;
    let cancelled = false;
    void getCryptoMarketPrices([cryptoSymbol])
      .catch(() => [])
      .then((prices) => {
        if (cancelled) return;
        const match = prices.find(
          (p) => p.symbol.toUpperCase() === cryptoSymbol.toUpperCase(),
        );
        setMarketPriceEur(match?.priceKnown ? (match.priceEur ?? null) : null);
      });
    return () => {
      cancelled = true;
    };
  }, [cryptoSymbol, showPriceField]);

  function handleTotalChange(raw: string) {
    setTotalDraft(raw);
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const amt = Number(amountValue);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const unit = unitPriceFromTotal(parsed, amt);
    if (unit !== null) {
      form.setValue('priceAtTransaction', Math.round(unit * 1e8) / 1e8, {
        shouldValidate: true,
      });
    }
  }

  const priceSanity = useMemo(
    () =>
      evaluatePriceSanity({
        symbol: cryptoSymbol,
        unitPrice: priceValue,
        marketPriceEur,
        transactionDate: dateValue,
      }),
    [cryptoSymbol, priceValue, marketPriceEur, dateValue],
  );

  const impliedTotal = impliedTotalEur(Number(priceValue), Number(amountValue));
  const shownTotal = isTotalFocused
    ? totalDraft
    : impliedTotal !== null
      ? String(Number(impliedTotal.toFixed(2)))
      : '';

  function formatEur(value: number, maximumFractionDigits = 2): string {
    return value.toLocaleString('es-ES', {
      minimumFractionDigits: 2,
      maximumFractionDigits,
    });
  }

  async function onSubmit(values: CryptoFormValues) {
    if (!session?.user.id) {
      alert('Debes iniciar sesión');
      return;
    }

    setIsSubmitting(true);

    try {
      const data = {
        ...values,
        transactionDate: new Date(values.transactionDate).toISOString(),
      };

      const saved = transaction
        ? await updateCryptoTransaction(transaction.id, data)
        : await createCryptoTransaction(data);
      if (!saved) throw new Error('Save failed');

      if (onDone) {
        onDone(true);
        return;
      }
      router.push('/investment/crypto');
      router.refresh();
    } catch (error) {
      console.error('Error saving transaction:', error);
      alert('Error al guardar la transacción');
      // Only here: after a good save this page stays on screen until the next one loads.
      setIsSubmitting(false);
    }
  }

  const title = transaction ? 'Editar transacción' : 'Nueva transacción cripto';

  const body = (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          {/* Date */}
          <FormField
            control={form.control}
            name="transactionDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="px-1 text-[13px] text-subtle">
                  Fecha
                </FormLabel>
                <FormControl>
                  <Input type="date" data-first-field {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Transaction Type */}
          <FormField
            control={form.control}
            name="transactionType"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="px-1 text-[13px] text-subtle">
                  Tipo
                </FormLabel>
                <Select
                  onValueChange={field.onChange}
                  defaultValue={field.value}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona tipo" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {transactionTypes.map((type) => (
                      <SelectItem key={type.value} value={type.value}>
                        {type.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Crypto Symbol */}
          <FormField
            control={form.control}
            name="cryptoSymbol"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="px-1 text-[13px] text-subtle">
                  Criptomoneda
                </FormLabel>
                <FormControl>
                  <Combobox
                    ref={field.ref}
                    options={cryptoSymbols}
                    value={field.value}
                    onChange={field.onChange}
                    placeholder="Seleccionar cripto..."
                    loading={optionsLoading}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Amount */}
          <FormField
            control={form.control}
            name="amount"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="px-1 text-[13px] text-subtle">
                  Cantidad
                </FormLabel>
                <FormControl>
                  <Input type="number" step="0.00000001" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Price at Transaction (for deposits/withdrawals/genesis) */}
          {showPriceField && (
            <>
              <div className="col-span-2 grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="priceAtTransaction"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="px-1 text-[13px] text-subtle">
                        Precio por unidad (EUR)
                      </FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          step="0.01"
                          {...field}
                          value={field.value ?? ''}
                          onChange={(e) =>
                            field.onChange(
                              e.target.value
                                ? parseFloat(e.target.value)
                                : null,
                            )
                          }
                        />
                      </FormControl>
                      <FormDescription className="px-1 text-[12px] text-faint">
                        {impliedTotal !== null && (
                          <>≈ Total: €{formatEur(impliedTotal)}. </>
                        )}
                        {marketPriceEur !== null &&
                          cryptoSymbol &&
                          `Mercado hoy: €${formatEur(marketPriceEur, 6)}/${cryptoSymbol}`}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormItem>
                  <FormLabel className="px-1 text-[13px] text-subtle">
                    Total (EUR)
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      value={shownTotal}
                      onChange={(e) => handleTotalChange(e.target.value)}
                      onFocus={() => setIsTotalFocused(true)}
                      onBlur={() => setIsTotalFocused(false)}
                      placeholder={
                        Number(amountValue) > 0
                          ? 'Total pagado'
                          : 'Primero la cantidad'
                      }
                      disabled={!Number(amountValue)}
                    />
                  </FormControl>
                  <FormDescription className="px-1 text-[12px] text-faint">
                    Lo que pagaste en total; calcula el precio por unidad.
                  </FormDescription>
                </FormItem>
              </div>

              {marketPriceEur !== null && priceSanity.level !== 'ok' && (
                <p
                  className={
                    priceSanity.level === 'warn'
                      ? 'col-span-2 rounded-[14px] bg-negative/10 px-4 py-3 text-[13px] text-negative'
                      : 'col-span-2 px-1 text-[13px] text-subtle'
                  }
                >
                  {priceSanity.reason === 'stablecoin' &&
                    `${cryptoSymbol} es una stablecoin y debería cotizar cerca de su paridad (mercado actual: €${formatEur(marketPriceEur, 4)}). El precio introducido difiere un ${priceSanity.deviationPercent}%: comprueba que no hayas escrito el total pagado en lugar del precio por unidad.`}
                  {priceSanity.reason === 'recent-deviation' &&
                    `El precio difiere un ${priceSanity.deviationPercent}% del mercado actual (€${formatEur(marketPriceEur, 6)}/${cryptoSymbol}). Si pagaste un total fijo en euros, introdúcelo en el campo Total y se calculará el precio por unidad.`}
                  {priceSanity.reason === 'historical-deviation' &&
                    `El precio difiere un ${priceSanity.deviationPercent}% del mercado actual (€${formatEur(marketPriceEur, 6)}/${cryptoSymbol}). Puede ser correcto si la compra es antigua, pero revísalo.`}
                </p>
              )}
            </>
          )}

          {/* Exchange Fields */}
          {showExchangeFields && (
            <>
              <FormField
                control={form.control}
                name="toCryptoSymbol"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="px-1 text-[13px] text-subtle">
                      Cripto destino
                    </FormLabel>
                    <FormControl>
                      <Combobox
                        ref={field.ref}
                        options={cryptoSymbols}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        placeholder="Seleccionar cripto destino..."
                        loading={optionsLoading}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="toAmount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="px-1 text-[13px] text-subtle">
                      Cantidad recibida
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.00000001"
                        {...field}
                        value={field.value ?? ''}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value ? parseFloat(e.target.value) : null,
                          )
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}

          {/* Wallet Fields */}
          {showWalletFields && (
            <>
              <FormField
                control={form.control}
                name="fromWallet"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="px-1 text-[13px] text-subtle">
                      Desde wallet
                    </FormLabel>
                    <FormControl>
                      <Combobox
                        ref={field.ref}
                        options={wallets}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        placeholder="Seleccionar wallet origen..."
                        loading={optionsLoading}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="toWallet"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="px-1 text-[13px] text-subtle">
                      A wallet
                    </FormLabel>
                    <FormControl>
                      <Combobox
                        ref={field.ref}
                        options={wallets}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        placeholder="Seleccionar wallet destino..."
                        loading={optionsLoading}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}

          {/* Fee */}
          <FormField
            control={form.control}
            name="fee"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="px-1 text-[13px] text-subtle">
                  Comisión
                </FormLabel>
                <FormControl>
                  <Input type="number" step="0.00000001" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Fee Crypto */}
          <FormField
            control={form.control}
            name="feeCrypto"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="px-1 text-[13px] text-subtle">
                  Cripto de la comisión
                </FormLabel>
                <FormControl>
                  <Combobox
                    ref={field.ref}
                    options={cryptoSymbols}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    placeholder="Seleccionar cripto..."
                    loading={optionsLoading}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* External TX ID */}
          <FormField
            control={form.control}
            name="externalTxId"
            render={({ field }) => (
              <FormItem className="col-span-2">
                <FormLabel className="px-1 text-[13px] text-subtle">
                  ID de transacción u orden
                </FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ''}
                    placeholder="ID de transacción blockchain o exchange"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Notes */}
          <FormField
            control={form.control}
            name="notes"
            render={({ field }) => (
              <FormItem className="col-span-2">
                <FormLabel className="px-1 text-[13px] text-subtle">
                  Notas
                </FormLabel>
                <FormControl>
                  <Textarea
                    {...field}
                    value={field.value ?? ''}
                    placeholder="Notas adicionales..."
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={() => (onDone ? onDone(false) : router.back())}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            data-shortcut="save"
            tabIndex={0}
            // The form state is on first, while the fields are checked.
            disabled={form.formState.isSubmitting || isSubmitting}
            className="sm:min-w-32"
          >
            {isSubmitting
              ? 'Guardando...'
              : transaction
                ? 'Actualizar'
                : 'Guardar'}
            {!isSubmitting && <SaveHint />}
          </Button>
        </div>
      </form>
    </Form>
  );

  if (variant === 'sheet') {
    return (
      <div className="space-y-5">
        <h2 className="pr-10 text-[22px] font-semibold tracking-[-0.03em]">
          {title}
        </h2>
        {body}
      </div>
    );
  }

  return (
    <>
      <PageHeader title={title} eyebrow="Cripto" />
      <div className="rounded-[20px] border border-hairline bg-surface p-5">
        {body}
      </div>
    </>
  );
}
