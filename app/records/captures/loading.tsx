import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return (
    <div
      aria-busy="true"
      aria-label="Cargando capturas"
      className="mx-auto w-full max-w-2xl"
    >
      <div className="pb-4 pt-4 md:pt-8">
        <Skeleton className="mb-2 h-4 w-24 rounded-lg" />
        <Skeleton className="h-9 w-40 rounded-xl" />
      </div>
      <Skeleton className="mb-7 h-4 w-full max-w-sm rounded-lg" />
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[116px] w-full rounded-[20px]" />
        ))}
      </div>
    </div>
  );
}
