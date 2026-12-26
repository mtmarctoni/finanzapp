import { SafeboxSkeleton } from '@/components/safebox/safebox-view';
import { Skeleton } from '@/components/ui/skeleton';

export default function CashLoading() {
  return (
    <div aria-busy="true" aria-label="Cargando caja débil">
      <div className="pb-4 pt-4 md:pt-8">
        <Skeleton className="mb-2 h-4 w-16 rounded-md" />
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
      <SafeboxSkeleton />
    </div>
  );
}
