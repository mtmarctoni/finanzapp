'use client';

import { useState } from 'react';

import { RecordForm } from '@/components/recurring/record-form';
import { formOf, inputOf } from '@/components/recurring/utils';
import { focusFirstField } from '@/components/shortcuts/first-field';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import type { PaymentRecord } from '@/types/recurring';

const NOT_SAVED = 'No se ha podido guardar. Inténtalo otra vez.';
/** With these the server says in Spanish what is wrong with the payment. */
const REFUSED = new Set([400, 404, 409, 422]);

interface PaymentFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null: a new payment. */
  payment: PaymentRecord | null;
  /** After it is stored. The window is closed then. */
  onSaved: () => void;
}

/** The form of a payment in its window. It saves by itself. */
export function PaymentFormDialog({
  open,
  onOpenChange,
  payment,
  onSaved,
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
        className="sm:max-w-xl"
      >
        <DialogTitle className="sr-only">
          {payment ? 'Editar recurrente' : 'Nuevo recurrente'}
        </DialogTitle>
        <PaymentForm
          payment={payment}
          saving={saving}
          onSaving={setSaving}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      </DialogContent>
    </Dialog>
  );
}

/** It lives as long as the window is open, so each opening starts afresh. */
function PaymentForm({
  payment,
  saving,
  onSaving,
  onClose,
  onSaved,
}: {
  payment: PaymentRecord | null;
  saving: boolean;
  onSaving: (saving: boolean) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [formData, setFormData] = useState(() => formOf(payment));
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    onSaving(true);
    setError(null);
    try {
      const input = inputOf(formData, payment);
      const response = await fetch('/api/recurring', {
        method: payment ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payment ? { ...input, id: payment.id } : input),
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
      loading={saving}
      error={error}
      onChange={setFormData}
      onCancel={onClose}
      onSubmit={() => void save()}
    />
  );
}
