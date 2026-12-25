'use client';

import { useRef } from 'react';

import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from '@/components/ui/toast';
import { useToast, waitsForAnswer } from '@/hooks/use-toast';

type Message = ReturnType<typeof useToast>['toasts'][number];

const OPEN_WINDOW_OR_LIST =
  '[role="dialog"][data-state="open"], [data-radix-popper-content-wrapper]';

/**
 * Radix closes a message with any Esc, also one that was meant for the page. A
 * message that waits for an answer stays, unless it has the focus. It also goes
 * when a window or a list is open under it: Radix gives Esc only to what came
 * last, so the window would never get the key.
 */
function Message({
  title,
  description,
  action,
  onOpenChange,
  ...props
}: Message) {
  const ref = useRef<HTMLLIElement>(null);
  const stays = useRef(false);

  return (
    <Toast
      {...props}
      ref={ref}
      onEscapeKeyDown={(event) => {
        const inMessages = ref.current?.parentElement?.contains(
          event.target as Node,
        );
        stays.current =
          waitsForAnswer(props) &&
          !inMessages &&
          !document.querySelector(OPEN_WINDOW_OR_LIST);
      }}
      onOpenChange={(open) => {
        if (!stays.current) onOpenChange?.(open);
        stays.current = false;
      }}
    >
      <div className="grid gap-1">
        {title && <ToastTitle>{title}</ToastTitle>}
        {description && <ToastDescription>{description}</ToastDescription>}
      </div>
      {action}
      <ToastClose />
    </Toast>
  );
}

export function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider>
      {toasts.map((message) => (
        <Message key={message.id} {...message} />
      ))}
      <ToastViewport />
    </ToastProvider>
  );
}
