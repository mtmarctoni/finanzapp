/**
 * Core finance entry type representing a financial transaction
 */
export type Entry = {
  id: string;
  fecha: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  cantidad: number;
  detalle1: string | null;
  detalle2: string | null;
  quien: string;
  /** Free-form labels; empty when the entry has none. */
  tags: string[];
  /**
   * A measured number (km, litres...). Postgres NUMERIC may arrive as a
   * string. Set exactly when `dato_unidad` is set.
   */
  dato_valor: number | string | null;
  /** Unit of `dato_valor`. */
  dato_unidad: string | null;
  /** Payment count, when the entry belongs to a counted recurring record. */
  pago?: PaymentCount | null;
  created_at: string;
  updated_at: string;
};

/**
 * Where an entry sits in a counted recurring record: it is payment `numero`,
 * `pagado` has been paid up to and including it, and `total` is the plan's
 * total (null when the plan has no known end).
 */
export type PaymentCount = {
  numero: number;
  pagado: number;
  total: number | null;
};

/**
 * Recurring record type
 */
export type RecurringRecord = {
  /**
   * Unique identifier for the recurring record
   */
  id: string;
  /**
   * Name of the recurring record
   */
  name: string;
  /**
   * Type of transaction (Ingreso, Gasto, Inversión)
   */
  accion: 'Ingreso' | 'Gasto' | 'Inversión';
  /**
   * Type of transaction (e.g. 'Ingreso', 'Gasto', 'Inversión')
   */
  tipo: string;
  /**
   * First detail of the recurring record
   */
  detalle1: string;
  /**
   * Second detail of the recurring record
   */
  detalle2: string;
  /**
   * Who paid (payer) - defaults to "Yo" (Me)
   */
  quien: string;
  /**
   * Amount of the recurring record
   */
  amount: number;
  /**
   * Frequency of the recurring record (monthly, weekly, biweekly, or yearly)
   */
  frequency: 'monthly' | 'weekly' | 'biweekly' | 'yearly';
  /**
   * Whether the recurring record is active or not
   */
  active: boolean;
  /**
   * Day of the month for the recurring record
   */
  dia: number;
  /**
   * Payment platform of the recurring record
   */
  plataforma_pago: string;
  /**
   * Tags copied onto every entry the record generates
   */
  tags: string[];
  /**
   * Whether the entries it generates are counted as numbered payments
   */
  cuenta_pagos: boolean;
  /**
   * Total amount of the plan, null when it has no known end (Postgres
   * NUMERIC may arrive as a string)
   */
  plan_total: number | string | null;
  /**
   * Date of the last generated transaction (null if never generated)
   */
  lastGenerated: string | null;
  /**
   * Date the recurring record was created
   */
  createdAt: string;
  /**
   * Date the recurring record was last updated
   */
  updatedAt: string;
};

/**
 * Crypto transaction types
 */
export type CryptoTransactionType =
  | 'deposit' // Buying crypto (linked to finance_entries with tipo="Cripto D")
  | 'withdrawal' // Selling crypto (linked to finance_entries with tipo="Cripto W")
  | 'wallet_transfer' // Moving crypto between wallets
  | 'exchange' // Trading one crypto for another
  | 'staking' // Staking rewards
  | 'airdrop' // Received airdrop
  | 'fee' // Network/transaction fees
  | 'genesis'; // Initial acquisition (not linked to finance_entries)

/**
 * Crypto wallet types
 */
type CryptoWalletType = 'exchange' | 'hardware' | 'software' | 'paper';

/**
 * Crypto transaction record
 */
export type CryptoTransaction = {
  id: string;
  recordId: string | null; // Link to finance_entries (for deposits/withdrawals)
  transactionType: CryptoTransactionType;
  cryptoSymbol: string; // e.g., BTC, ETH, USDT
  amount: number;
  priceAtTransaction: number | null; // Fiat price at time of transaction
  toCryptoSymbol: string | null; // For exchanges
  toAmount: number | null; // Amount received in exchange
  fromWallet: string | null;
  toWallet: string | null;
  fee: number;
  feeCrypto: string | null;
  notes: string | null;
  transactionDate: string;
  externalTxId: string | null; // Blockchain tx ID or exchange order ID
  userId: string;
  createdAt: string;
  updatedAt: string;
};

/**
 * Crypto wallet record
 */
export type CryptoWallet = {
  id: string;
  userId: string;
  name: string;
  walletType: CryptoWalletType;
  address: string | null;
  notes: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

/**
 * Form data for creating/updating crypto transactions
 */
export type CryptoTransactionFormData = {
  recordId?: string | null;
  transactionType: CryptoTransactionType;
  cryptoSymbol: string;
  amount: number;
  priceAtTransaction?: number | null;
  toCryptoSymbol?: string | null;
  toAmount?: number | null;
  fromWallet?: string | null;
  toWallet?: string | null;
  fee?: number;
  feeCrypto?: string | null;
  notes?: string | null;
  transactionDate: string;
  externalTxId?: string | null;
};

/**
 * Summary of crypto holdings
 */
export type CryptoHoldingsSummary = {
  symbol: string;
  totalAmount: number;
  totalInvested: number;
  averagePrice: number;
  currentValue?: number; // Will be populated when we add price API
  profitLoss?: number;
  profitLossPercent?: number;
};

/**
 * Current market price for a crypto symbol, as resolved by the price
 * service (CoinGecko with a Postgres cache).
 */
export type CryptoSymbolPrice = {
  symbol: string;
  priceEur: number | null;
  fetchedAt: string | null;
  stale: boolean;
  priceKnown: boolean;
};

/**
 * Per-symbol portfolio position computed with the average cost basis method
 */
export type CryptoPosition = {
  symbol: string;
  amount: number;
  costBasis: number;
  averageCost: number;
  realizedPL: number;
  price: CryptoSymbolPrice;
  currentValue: number | null;
  unrealizedPL: number | null;
  unrealizedPLPercent: number | null;
};

/**
 * Portfolio-wide totals for the crypto overview
 */
type CryptoPortfolioTotals = {
  totalValue: number | null;
  totalCostBasis: number;
  unrealizedPL: number | null;
  unrealizedPLPercent: number | null;
  realizedPL: number;
};

/**
 * Full payload for the crypto overview section
 */
export type CryptoPortfolioOverview = {
  positions: CryptoPosition[];
  totals: CryptoPortfolioTotals;
  pricesUpdatedAt: string | null;
  missingPrices: string[];
};

/**
 * Safebox movement types
 *
 * - `opening`: the initial cash count that starts the safebox ledger
 * - `deposit`: cash put into the safe (not income)
 * - `withdrawal`: cash taken out of the safe, e.g. into the wallet (not an
 *   expense; later wallet spending is a normal finance entry)
 * - `adjustment`: signed correction after a physical count (counted minus
 *   expected), never zero
 */
export type SafeboxMovementType =
  | 'opening'
  | 'deposit'
  | 'withdrawal'
  | 'adjustment';

/**
 * Safebox movement record. Amounts are positive magnitudes for
 * opening/deposit/withdrawal and signed for adjustment.
 */
export type SafeboxMovement = {
  id: string;
  movementType: SafeboxMovementType;
  amount: number;
  note: string | null;
  movementDate: string;
  createdAt: string;
};

/** Input for recording a new safebox movement. */
export type SafeboxMovementInput = {
  movementType: SafeboxMovementType;
  amount: number;
  note?: string | null;
  movementDate: string;
};

/**
 * Aggregated safebox state. The balance is derived from every movement, so
 * it always matches the history: opening + deposits - withdrawals +
 * adjustments.
 */
export type SafeboxSummary = {
  balance: number;
  totalIn: number;
  totalOut: number;
  totalAdjustments: number;
  movementCount: number;
  hasOpening: boolean;
};

/** A movement annotated with the safebox balance right after it happened. */
export type SafeboxMovementWithBalance = SafeboxMovement & {
  balanceAfter: number;
};

/** How many bills of each value. */
export type Bills = Record<500 | 200 | 100 | 50, number>;

/** Counted minus expected. `bills` is null when only the amount was known before. */
export type SafeboxDifference = { amount: number; bills: Bills | null };

/**
 * One row of the cash box.
 *
 * - `deposit` and `withdrawal`: cash put in or taken out. Neither is income
 *   nor an expense: the money only changes its place.
 * - `count`: the bills that were there at that moment.
 * - `opening` and `adjustment`: only in rows from before the app knew bills.
 *   The adjustment is the one with a signed amount.
 */
export type SafeboxRow = {
  id: string;
  movementType: 'opening' | 'deposit' | 'withdrawal' | 'adjustment' | 'count';
  amount: number;
  /** Null in a row from before the app knew bills. */
  bills: Bills | null;
  note: string | null;
  movementDate: string;
  createdAt: string;
  /** The cash right after this row. */
  balanceAfter: number;
  /** Only of a count. Null when it is the first row of all. */
  difference: SafeboxDifference | null;
};

/** The cash now, and every row, newest first. */
export type SafeboxState = {
  amount: number;
  bills: Bills | null;
  rows: SafeboxRow[];
};

/** What the app writes. Without a date it is now, by the clock of the server. */
export type NewSafeboxMovement = {
  movementType: 'deposit' | 'withdrawal' | 'count';
  bills: Bills;
  note?: string | null;
  movementDate?: string;
};

/**
 * Why the in-app receipt form shows a warning above the prefill. A person
 * checks every field there, so only what is easy to miss is flagged:
 * - `confianza`: the model was unsure of its read;
 * - `moneda`: the receipt is in another currency;
 * - `importes`: two different euro amounts were read.
 */
export type ReceiptReviewReason = 'confianza' | 'moneda' | 'importes';
