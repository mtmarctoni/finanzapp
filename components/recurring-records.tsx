'use client';

import { useMemo, useState } from 'react';

import { PaymentFormDialog } from '@/components/recurring/payment-form-dialog';
import {
  RecordDetail,
  RecordDetailPanel,
} from '@/components/recurring/record-detail-panel';
import { RecordsControls } from '@/components/recurring/records-controls';
import { RecordsList } from '@/components/recurring/records-list';
import { RecurringHeader } from '@/components/recurring/recurring-header';
import { SummaryCards } from '@/components/recurring/summary-cards';
import type { FilterState, SortState } from '@/components/recurring/types';
import { useIsWide } from '@/components/recurring/use-is-wide';
import { useRecurringRecords } from '@/components/recurring/use-recurring-records';
import { nextDate, perMonth, signedAmount } from '@/components/recurring/utils';
import { focusFirstField } from '@/components/shortcuts/first-field';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { matchesSearch, searchWords } from '@/lib/search-text';
import type { PaymentRecord } from '@/types/recurring';

/** By the next date. Without one a payment comes last, by name. */
function byDate(left: PaymentRecord, right: PaymentRecord): number {
  const [a, b] = [nextDate(left), nextDate(right)];
  if (a === b) return left.name.localeCompare(right.name);
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

interface RecurringRecordsProps {
  /** The day in Madrid. Only the server asks for it. */
  today: string;
  /** The payment that the address names: `?pago=<id>`. */
  pago?: string;
}

/** Todos: every payment, with its search, its filters and its side panel. */
export default function RecurringRecords({
  today,
  pago,
}: RecurringRecordsProps) {
  const { recurringRecords, loading, fetchRecurringRecords, deleteRecord } =
    useRecurringRecords();

  /** The payment in the form. Null: a new one. */
  const [editing, setEditing] = useState<PaymentRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [filter, setFilter] = useState<FilterState>('all');
  const [sortBy, setSortBy] = useState<SortState>('date');
  const [search, setSearch] = useState('');
  const [chosenId, setChosenId] = useState(pago);
  const [detailOpen, setDetailOpen] = useState(pago !== undefined);
  const isWide = useIsWide();

  // The first one, until a payment is chosen or when that one is gone.
  const chosenExists = recurringRecords.some(({ id }) => id === chosenId);
  const selectedRecordId =
    (chosenExists ? chosenId : recurringRecords[0]?.id) ?? null;

  const openForm = (record: PaymentRecord | null) => {
    setDetailOpen(false);
    setEditing(record);
    setFormOpen(true);
  };

  const handleDeleteRecord = async (record: PaymentRecord) => {
    const ok = await deleteRecord(record);
    if (ok) setDetailOpen(false);
  };

  const activeRecords = recurringRecords.filter(
    (record) => record.active,
  ).length;
  const inactiveRecords = recurringRecords.length - activeRecords;
  const monthlyIncome = perMonth(
    recurringRecords,
    (record) => record.accion === 'Ingreso',
  );
  const monthlyCommitted = perMonth(
    recurringRecords,
    (record) => record.accion !== 'Ingreso',
  );
  const nextCharge = recurringRecords
    .filter((record) => record.accion !== 'Ingreso')
    .toSorted(byDate)
    .map((record) => ({ name: record.name, date: nextDate(record) }))
    .at(0);

  const filteredRecords = useMemo(() => {
    const words = searchWords(search);

    const byFilter = recurringRecords.filter((record) => {
      if (filter === 'active') return record.active;
      if (filter === 'inactive') return !record.active;
      return true;
    });

    const bySearch = byFilter.filter((record) =>
      matchesSearch(
        [
          record.name,
          record.accion,
          record.tipo,
          record.plataforma_pago,
          record.detalle1,
          record.detalle2,
          record.quien,
          ...record.tags,
        ],
        words,
      ),
    );

    return [...bySearch].toSorted((left, right) => {
      if (sortBy === 'name') return left.name.localeCompare(right.name);
      if (sortBy === 'amount')
        return Math.abs(signedAmount(right)) - Math.abs(signedAmount(left));
      return byDate(left, right);
    });
  }, [filter, recurringRecords, search, sortBy]);

  const selectedRecord =
    filteredRecords.find((record) => record.id === selectedRecordId) ?? null;
  const hasActiveFilters =
    search.trim().length > 0 || filter !== 'all' || sortBy !== 'date';

  return (
    <>
      <RecurringHeader onNew={() => openForm(null)} />

      <div className="space-y-6">
        <SummaryCards
          activeRecords={activeRecords}
          inactiveRecords={inactiveRecords}
          monthlyCommitted={monthlyCommitted}
          monthlyIncome={monthlyIncome}
          monthlyEstimate={monthlyIncome - monthlyCommitted}
          nextCharge={nextCharge}
          today={today}
        />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="min-w-0 space-y-3">
            <h2 className="px-1 text-[17px] font-semibold tracking-[-0.02em]">
              Tus recurrentes
            </h2>
            <RecordsControls
              search={search}
              filter={filter}
              sortBy={sortBy}
              resultsCount={filteredRecords.length}
              hasActiveFilters={hasActiveFilters}
              onSearchChange={setSearch}
              onFilterChange={setFilter}
              onSortChange={setSortBy}
              onClearFilters={() => {
                setSearch('');
                setFilter('all');
                setSortBy('date');
              }}
            />
            <RecordsList
              records={filteredRecords}
              today={today}
              selectedRecordId={selectedRecordId}
              showSelection={isWide}
              onSelectRecord={setChosenId}
              onOpenRecord={(id) => {
                setChosenId(id); // In Safari a click gives no focus.
                if (!isWide) setDetailOpen(true);
              }}
            />
          </section>

          <div className="lg:pt-10">
            {isWide && (
              <RecordDetailPanel
                record={selectedRecord}
                today={today}
                loading={loading}
                onEdit={openForm}
                onDelete={handleDeleteRecord}
              />
            )}
          </div>
        </div>
      </div>

      <Dialog
        open={!isWide && detailOpen && chosenExists && Boolean(selectedRecord)}
        onOpenChange={setDetailOpen}
      >
        <DialogContent
          aria-describedby={undefined}
          onOpenAutoFocus={focusFirstField}
        >
          {selectedRecord && (
            <RecordDetail
              record={selectedRecord}
              today={today}
              loading={loading}
              onEdit={openForm}
              onDelete={handleDeleteRecord}
              titleAs={DialogTitle}
            />
          )}
        </DialogContent>
      </Dialog>

      <PaymentFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        payment={editing}
        onSaved={() => void fetchRecurringRecords()}
      />
    </>
  );
}
