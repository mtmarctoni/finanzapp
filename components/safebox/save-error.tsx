import { bringIntoView } from '@/components/bring-into-view';

/** Why a save failed. In a low window the end of the form is out of sight. */
export function SaveError({ message }: { message: string }) {
  return (
    // Always the same function, so that it runs once and not at each key.
    <p ref={bringIntoView} role="alert" className="text-[13px] text-negative">
      {message}
    </p>
  );
}
