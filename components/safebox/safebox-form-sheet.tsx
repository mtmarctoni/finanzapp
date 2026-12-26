'use client';

import { useEffect, useState } from 'react';

import { focusFirstField } from '@/components/shortcuts/first-field';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { SafeboxRow } from '@/types/finance';

import { SafeboxCountForm } from './safebox-count-form';
import { SafeboxMovementForm } from './safebox-movement-form';

export type SafeboxFormMode = 'deposit' | 'withdrawal' | 'count';

const OPEN_FORM_EVENT = 'finanzapp:safebox-open-form';

export function openSafeboxForm(mode: SafeboxFormMode) {
  window.dispatchEvent(
    new CustomEvent<SafeboxFormMode>(OPEN_FORM_EVENT, { detail: mode }),
  );
}

const TITLES: Record<SafeboxFormMode, string> = {
  deposit: 'Ingresar efectivo',
  withdrawal: 'Retirar efectivo',
  count: 'Contar efectivo',
};

/** The one window of the page, for its three forms. */
export function SafeboxFormSheet({
  rows,
  onOpen,
  onSaved,
}: {
  rows: SafeboxRow[];
  /** Loads the rows again. They can be older than a count on another device. */
  onOpen: () => void;
  /** Loads the page again. */
  onSaved: () => void;
}): React.JSX.Element {
  // The form stays in here while its window closes. Each opening has its own
  // id: it starts with an empty form, and it saves one row, also when the
  // person has to press twice.
  const [{ id, mode, isOpen }, setForm] = useState<{
    id: string;
    mode: SafeboxFormMode;
    isOpen: boolean;
  }>({ id: '', mode: 'deposit', isOpen: false });

  useEffect(() => {
    const open = (event: Event) => {
      const { detail } = event as CustomEvent<SafeboxFormMode>;
      setForm({ id: crypto.randomUUID(), mode: detail, isOpen: true });
      onOpen();
    };
    window.addEventListener(OPEN_FORM_EVENT, open);
    return () => window.removeEventListener(OPEN_FORM_EVENT, open);
  }, [onOpen]);

  // A save can end after its window was closed and the next one was opened.
  const close = () =>
    setForm((last) => (last.id === id ? { ...last, isOpen: false } : last));

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent
        onOpenAutoFocus={focusFirstField}
        className="gap-1 sm:max-w-md"
      >
        <DialogTitle className="text-[20px] font-bold tracking-[-0.02em]">
          {TITLES[mode]}
        </DialogTitle>
        {mode === 'count' ? (
          <SafeboxCountForm
            key={id}
            id={id}
            onSaved={onSaved}
            onClose={close}
          />
        ) : (
          <SafeboxMovementForm
            key={id}
            id={id}
            mode={mode}
            rows={rows}
            onSaved={onSaved}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
