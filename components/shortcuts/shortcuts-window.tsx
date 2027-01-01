'use client';

import { Fragment, useEffect, useState } from 'react';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { GO_KEYS } from '@/config';

import { focusFirstField } from './first-field';
import { OPEN_SHORTCUTS_EVENT } from './shortcut-events';
import { useIsMac } from './use-is-mac';

type Line = {
  text: string;
  keys: string[];
  /** Either key does it. Without this, the keys go together. */
  either?: boolean;
};

const GO_LINES: Line[] = GO_KEYS.map(({ key, name }) => ({
  text: name,
  keys: ['G', key.toUpperCase()],
}));

const LIST_LINES: Line[] = [
  { text: 'Buscar', keys: ['B', '/'], either: true },
  { text: 'Moverse', keys: ['↓', '↑'] },
  { text: 'Abrir (en Capturas, confirmar)', keys: ['↵'] },
  { text: 'Editar', keys: ['E'] },
  { text: 'Duplicar', keys: ['D'] },
  { text: 'Eliminar', keys: ['⌫'] },
  { text: 'Marcar (en Recurrentes)', keys: ['Espacio'] },
  { text: 'Página o mes anterior y siguiente', keys: ['⇧←', '⇧→'] },
];

function Group({
  title,
  lines,
  className,
}: {
  title: string;
  lines: Line[];
  className?: string;
}) {
  return (
    <section className={className}>
      <h3 className="px-1 pb-2 text-[13px] font-semibold text-subtle">
        {title}
      </h3>
      <dl className="rounded-[20px] border border-hairline bg-surface px-4">
        {lines.map(({ text, keys, either }) => (
          <div
            key={text}
            className="flex min-h-10 flex-row-reverse items-center justify-between gap-4 border-t border-hairline py-1.5 text-[14px] first:border-t-0"
          >
            <dt className="flex shrink-0 items-center gap-1 text-[12px] text-faint">
              {keys.map((key, index) => (
                <Fragment key={key}>
                  {either && index > 0 && 'o'}
                  <kbd className="grid h-6 min-w-6 place-items-center rounded-md border border-hairline-strong bg-surface-2 px-1.5 font-sans text-[12px] font-medium text-foreground">
                    {key}
                  </kbd>
                </Fragment>
              ))}
            </dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** All the keys of the app. Opened with ? or from the side menu. */
export function ShortcutsWindow(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const mac = useIsMac();

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, show);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, show);
  }, []);

  const general: Line[] = [
    { text: 'Nuevo registro', keys: ['N'] },
    { text: 'Guardar', keys: [mac ? '⌘↵' : 'Ctrl ↵'] },
    { text: 'Asistente', keys: ['A'] },
    { text: 'Deshacer', keys: [mac ? '⌘Z' : 'Ctrl Z'] },
    { text: 'Mostrar u ocultar la caja', keys: ['M'] },
    { text: 'Ver los atajos', keys: ['?'] },
    { text: 'Cerrar', keys: ['Esc'] },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        aria-describedby={undefined}
        onOpenAutoFocus={focusFirstField}
        className="sm:max-w-2xl sm:gap-5 sm:p-6"
      >
        <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
          Atajos de teclado
        </DialogTitle>
        <div className="grid gap-5 sm:grid-cols-2">
          <Group title="General" lines={general} />
          <Group title="Ir a" lines={GO_LINES} className="sm:row-span-2" />
          <Group title="En listas" lines={LIST_LINES} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
