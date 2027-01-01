import { useCallback, useEffect, useState } from 'react';

import { useEntriesChanged } from '@/hooks/use-entries-changed';
import { useToast } from '@/hooks/use-toast';
import type { PaymentRecord } from '@/types/recurring';

interface UseRecurringRecordsResult {
  recurringRecords: PaymentRecord[];
  loading: boolean;
  fetchRecurringRecords: () => Promise<void>;
  deleteRecord: (record: PaymentRecord) => Promise<boolean>;
}

export function useRecurringRecords(): UseRecurringRecordsResult {
  const [recurringRecords, setRecurringRecords] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  const fetchRecurringRecords = useCallback(async () => {
    try {
      const response = await fetch('/api/recurring');
      if (!response.ok) throw new Error('Failed to fetch recurring records');
      const data = (await response.json()) as PaymentRecord[];
      setRecurringRecords(data);
    } catch (error: unknown) {
      console.error('Error fetching recurring records:', error);
      toast({
        title: 'Error',
        description: 'Error al cargar los registros recurrentes',
        variant: 'destructive',
      });
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing fetch-on-mount; restructuring is out of scope
    void fetchRecurringRecords();
  }, [fetchRecurringRecords]);
  const reload = useCallback(
    () => void fetchRecurringRecords(),
    [fetchRecurringRecords],
  );
  useEntriesChanged(reload);

  const deleteRecord = useCallback(
    async (record: PaymentRecord) => {
      if (
        !confirm(
          `¿Eliminar "${record.name}"? También desaparece de los meses anteriores, y sus registros se quedan. Si ya no viene, mejor páusalo o ponle un final.`,
        )
      )
        return false;

      try {
        setLoading(true);
        const response = await fetch('/api/recurring', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: record.id }),
        });

        if (!response.ok) throw new Error('Failed to delete recurring record');

        await fetchRecurringRecords();
        toast({
          title: 'Éxito',
          description: 'Registro recurrente eliminado correctamente',
        });
        return true;
      } catch (error: unknown) {
        console.error('Error deleting recurring record:', error);
        toast({
          title: 'Error',
          description: 'Error al eliminar el registro recurrente',
          variant: 'destructive',
        });
        return false;
      } finally {
        setLoading(false);
      }
    },
    [fetchRecurringRecords, toast],
  );

  return { recurringRecords, loading, fetchRecurringRecords, deleteRecord };
}
