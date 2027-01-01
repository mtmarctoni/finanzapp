import { cn } from '@/lib/utils';

/** A label with its field, and below it why the field could not be saved. */
export function Field({
  label,
  htmlFor,
  errorId,
  error,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  errorId?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <label
        htmlFor={htmlFor}
        className="block px-1 text-[13px] font-medium text-subtle"
      >
        {label}
      </label>
      {children}
      {error && (
        <p id={errorId} className="px-1 text-[13px] font-medium text-negative">
          {error}
        </p>
      )}
    </div>
  );
}

/** A quiet line that explains what stands above it. */
export function FieldNote({ children }: { children: React.ReactNode }) {
  return <p className="px-1 text-[13px] text-subtle">{children}</p>;
}
