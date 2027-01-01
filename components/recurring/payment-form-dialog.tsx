'use client';

import { useEffect, useState } from 'react';

import { RecordForm } from '@/components/recurring/record-form';
import {
  followRhythm,
  formFromEntry,
  formOf,
  inputOf,
} from '@/components/recurring/utils';
import { focusFirstField } from '@/components/shortcuts/first-field';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { foldText } from '@/lib/search-text';
import type { Entry } from '@/types/finance';
import type { PaymentRecord } from '@/types/recurring';

const NOT_SAVED = 'No se ha podido guardar. Inténtalo otra vez.';
/** With these the server says in Spanish what is wrong with the payment. */
const REFUSED = new Set([400, 404, 409, 422]);

interface PaymentFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null: a new payment. */
  payment: PaymentRecord | null;
  /** "Se repite": a new payment, filled in from this entry and linked to it. */
  fromEntry?: Entry;
  /** After it is stored. The window is closed then. */
  onSaved: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

/** The form of a payment in its window. It saves by itself. */
export function PaymentFormDialog({
  open,
  onOpenChange,
  payment,
  fromEntry,
  onSaved,
  onCloseAutoFocus,
}: PaymentFormDialogProps) {
  const [saving, setSaving] = useState(false);

  return (
    <Dialog
      open={open}
      // A window that closes during a save could not say that it failed.
      onOpenChange={(next) => !saving && onOpenChange(next)}
    >
      <DialogContent
        aria-describedby={undefined}
        onOpenAutoFocus={focusFirstField}
        onCloseAutoFocus={onCloseAutoFocus}
        className="sm:max-w-xl"
      >
        <DialogTitle className="sr-only">
          {payment ? 'Editar recurrente' : 'Nuevo recurrente'}
        </DialogTitle>
        <PaymentForm
          payment={payment}
          fromEntry={fromEntry}
          saving={saving}
          onSaving={setSaving}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      </DialogContent>
    </Dialog>
  );
}

/** All payments, to say that a name is there already. None until they are read. */
function usePayments(wanted: boolean): PaymentRecord[] {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);

  useEffect(() => {
    if (!wanted) return;
    const read = async () => {
      try {
        const response = await fetch('/api/recurring');
        if (!response.ok) throw new Error(`Status ${String(response.status)}`);
        setPayments((await response.json()) as PaymentRecord[]);
      } catch (cause: unknown) {
        // The form works without it.
        console.error('Error fetching recurring records:', cause);
      }
    };
    void read();
  }, [wanted]);

  return payments;
}

/** It lives as long as the window is open, so each opening starts afresh. */
function PaymentForm({
  payment,
  fromEntry,
  saving,
  onSaving,
  onClose,
  onSaved,
}: {
  payment: PaymentRecord | null;
  fromEntry?: Entry;
  saving: boolean;
  onSaving: (saving: boolean) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [formData, setFormData] = useState(() =>
    fromEntry ? formFromEntry(fromEntry) : formOf(payment),
  );
  const [error, setError] = useState<string | null>(null);

  const name = foldText(formData.name.trim());
  const namesake = usePayments(fromEntry !== undefined).find(
    (other) =>
      other.accion === formData.accion && foldText(other.name.trim()) === name,
  );

  const save = async () => {
    onSaving(true);
    setError(null);
    try {
      const input = inputOf(formData, payment);
      const response = await fetch('/api/recurring', {
        method: payment ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...input,
          id: payment?.id,
          entry_id: fromEntry?.id,
        }),
      });
      if (REFUSED.has(response.status)) {
        const refusal = (await response.json()) as { error: string };
        setError(refusal.error);
        return;
      }
      if (!response.ok) throw new Error(`Status ${String(response.status)}`);
      toast({
        title: 'Éxito',
        description: payment
          ? 'Registro recurrente actualizado correctamente'
          : 'Registro recurrente añadido correctamente',
      });
      onClose();
      onSaved();
    } catch (cause: unknown) {
      console.error('Error saving recurring record:', cause);
      setError(NOT_SAVED);
    } finally {
      onSaving(false);
    }
  };

  return (
    <RecordForm
      formData={formData}
      payment={payment}
      namesake={namesake}
      loading={saving}
      error={error}
      onChange={(next) => setFormData(fromEntry ? followRhythm(next) : next)}
      onCancel={onClose}
      onSubmit={() => void save()}
    />
  );
}
