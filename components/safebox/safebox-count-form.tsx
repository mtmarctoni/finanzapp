'use client';

import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useRef, useState } from 'react';

import { bringIntoView } from '@/components/bring-into-view';
import { formTimeZone } from '@/components/entry-date';
import { isTouchScreen } from '@/components/shortcuts/first-field';
import { SaveHint } from '@/components/shortcuts/save-hint';
import { Button } from '@/components/ui/button';
import { DialogDescription } from '@/components/ui/dialog';
import { useNow } from '@/hooks/use-now';
import {
  createSafeboxMovement,
  getSafebox,
  SafeboxRequestError,
} from '@/lib/safebox-data';
import { NO_BILLS } from '@/lib/safebox/bills';
import { differenceFrom, isMatch } from '@/lib/safebox/replay';
import type { Bills } from '@/types/finance';

import { BillsInput } from './bills-input';
import { SaveError } from './save-error';
import { differenceText, sinceText } from './words';

/** The button that had the cursor is gone. In a field, the cursor stays there. */
function takeCursor(button: HTMLElement | null) {
  if (!(document.activeElement instanceof HTMLInputElement)) button?.focus();
}

/**
 * The person counts first, and only then the app says if it matches. So this
 * form never says how much should be there.
 */
export function SafeboxCountForm({
  id,
  onSaved,
  onClose,
}: {
  /** Of the row that this form saves. */
  id: string;
  onSaved: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const now = useNow();
  const firstField = useRef<HTMLInputElement>(null);
  const [bills, setBills] = useState(NO_BILLS);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Why these bills do not match. */
  const [mismatch, setMismatch] = useState<{
    what: string;
    since: string;
  } | null>(null);
  /** Said after a save that needed no question. */
  const [result, setResult] = useState<string | null>(null);

  const start = () => {
    setIsBusy(true);
    setError(null);
  };
  const stop = (reason: string | null) => {
    setIsBusy(false);
    setError(reason);
  };

  /** True when it is stored. The buttons then stay off: the form is done. */
  const save = async () => {
    try {
      await createSafeboxMovement({ id, movementType: 'count', bills });
    } catch (reason) {
      stop(
        reason instanceof SafeboxRequestError
          ? reason.message
          : 'No se pudo guardar el recuento.',
      );
      return false;
    }
    onSaved();
    return true;
  };

  const compare = async () => {
    start();
    // Another device may have changed it since the page was loaded.
    const state = await getSafebox();
    // The person closed the window meanwhile.
    if (!firstField.current) return;
    if (!state) {
      stop('No se pudo comparar. Inténtalo de nuevo.');
      return;
    }
    const difference = differenceFrom(
      state.rows.length > 0 ? state : null,
      bills,
    );
    if (difference && !isMatch(difference)) {
      setMismatch({
        what: differenceText(difference),
        since: sinceText(state.rows, now, formTimeZone()),
      });
      stop(null);
      return;
    }
    if (await save()) {
      setResult(
        difference ? 'Cuadra. Recuento guardado.' : 'Recuento guardado.',
      );
    }
  };

  const saveAnyway = async () => {
    start();
    if (await save()) onClose();
  };

  const change = (next: Bills) => {
    // The answer on its way belongs to these numbers.
    if (isBusy) return;
    setBills(next);
    setMismatch(null);
    setError(null);
  };

  const countAgain = () => {
    change(bills);
    if (isTouchScreen()) return;
    firstField.current?.focus();
    firstField.current?.select();
  };

  if (result) {
    return (
      <div className="mt-3 space-y-5">
        <p
          role="status"
          className="flex items-center gap-3 rounded-[16px] bg-positive/10 px-4 py-3 text-[15px] font-medium"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-positive" />
          {result}
        </p>
        <div className="flex justify-end">
          <Button ref={takeCursor} variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <DialogDescription className="text-[13px] leading-snug text-subtle">
        Cuenta los billetes que hay en la caja. Después la app te dice si
        cuadra.
      </DialogDescription>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void compare();
        }}
        className="mt-4 space-y-4"
      >
        <BillsInput value={bills} onChange={change} firstRef={firstField} />

        {mismatch && (
          <div
            ref={bringIntoView}
            role="alert"
            className="flex gap-3 rounded-[16px] bg-negative/10 p-3.5"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-negative" />
            <div className="space-y-1 text-[13px] leading-snug text-subtle">
              <p className="text-[16px] font-semibold text-foreground">
                {mismatch.what}
              </p>
              <p>{mismatch.since}</p>
              <p className="text-[12px] text-faint">
                Si lo recuerdas más tarde, anótalo con su fecha.
              </p>
            </div>
          </div>
        )}

        {error && <SaveError message={error} />}

        {mismatch ? (
          <div key="mismatch" className="flex justify-end gap-2 pt-1">
            <Button
              ref={takeCursor}
              type="button"
              variant="secondary"
              onClick={countAgain}
              disabled={isBusy}
            >
              Volver a contar
            </Button>
            <Button
              type="button"
              data-shortcut="save"
              onClick={saveAnyway}
              disabled={isBusy}
            >
              {isBusy ? 'Guardando…' : 'Guardar recuento'}
              {!isBusy && <SaveHint />}
            </Button>
          </div>
        ) : (
          <div key="count" className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={isBusy}
            >
              Cancelar
            </Button>
            <Button type="submit" data-shortcut="save" disabled={isBusy}>
              {isBusy ? 'Comparando…' : 'Comparar'}
              {!isBusy && <SaveHint />}
            </Button>
          </div>
        )}
      </form>
    </>
  );
}
