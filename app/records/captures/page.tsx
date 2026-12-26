import { ChevronLeft } from 'lucide-react';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import {
  CaptureList,
  type CaptureRow,
} from '@/components/captures/capture-list';
import { PageHeader } from '@/components/page-header';
import { GoLink } from '@/components/shortcuts/page-change';
import { appNotes, hasHalfNote, readOriginal } from '@/lib/captures/notes';
import { isFromAgent, parseOrigen, reviewLabel } from '@/lib/captures/origen';
import { listCaptures, type CaptureEntry } from '@/lib/captures/repo';
import { shopName } from '@/lib/filing/comercio';
import { foldName } from '@/lib/filing/pairs';
import { shouldSplitTransaction } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/** Plain, serialisable rows: the driver hands back `Date` and numeric strings. */
function toRow(entry: CaptureEntry): CaptureRow {
  const state = parseOrigen(entry.origen);
  const cantidad = Number(entry.cantidad);
  const comercio = shopName(entry);
  const { mitad, ...source } = isFromAgent(entry.origen)
    ? agentParts(entry)
    : captureParts(entry, cantidad);
  const ctx = { sinEuros: cantidad === 0, mitad };
  return {
    id: entry.id,
    fecha: new Date(entry.fecha).toISOString(),
    tipo: entry.tipo,
    accion: entry.accion,
    comercio,
    // An entry filed under the shop's own name would show it twice.
    que: foldName(entry.que) === foldName(comercio) ? null : entry.que,
    plataforma_pago: entry.plataforma_pago,
    cantidad,
    reasons:
      state.kind === 'pending'
        ? state.reasons.map((reason) => reviewLabel(reason, ctx))
        : [],
    ...source,
  };
}

/** What a row shows that depends on where the entry came from. */
type SourceParts = Pick<CaptureRow, 'desde' | 'original' | 'notas'> & {
  /** Whether only the owner's half of a shared payment was stored. */
  mitad: boolean;
};

/** An agent writes no notes of the app: its Nota is what the person said. */
function agentParts(entry: CaptureEntry): SourceParts {
  const nota = entry.detalle1?.trim();
  return {
    // An entry from before the history has no name.
    desde: `Desde ${entry.creado_por ?? 'un agente'}`,
    original: null,
    notas: nota ? [nota] : [],
    mitad: shouldSplitTransaction(
      entry.plataforma_pago,
      entry.detalle1,
      entry.accion,
    ),
  };
}

function captureParts(entry: CaptureEntry, cantidad: number): SourceParts {
  // Nota holds the app's notes; older captures have them in Comercio.
  const inNota = appNotes(entry.detalle1);
  const noted = inNota.length > 0 ? entry.detalle1 : entry.detalle2;
  // Without its euros the entry shows the original amount as the headline,
  // so that note is not repeated below.
  const original = cantidad > 0 ? null : readOriginal(noted);
  return {
    desde: 'Desde una captura',
    original,
    notas: appNotes(noted).filter(
      (note) => original === null || readOriginal(note) === null,
    ),
    mitad: hasHalfNote(noted),
  };
}

export default async function CapturesPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) {
    redirect('/auth/signin');
  }

  const { pending, recent } = await listCaptures(session.user.id);

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader
        eyebrow={
          <GoLink
            href="/records"
            tabIndex={0} // Safari skips a link without it.
            className="-ml-1 inline-flex items-center gap-0.5 text-subtle transition-colors hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            Registros
          </GoLink>
        }
        title="Capturas"
      />
      <p className="-mt-2 mb-5 text-[13px] text-subtle">
        Movimientos guardados desde capturas de tu banco o por un agente. Los de
        «Por revisar» esperan hasta que los confirmes o los edites.
      </p>
      <CaptureList pending={pending.map(toRow)} recent={recent.map(toRow)} />
    </div>
  );
}
