import { ChevronLeft } from 'lucide-react';
import { getServerSession } from 'next-auth';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import {
  CaptureList,
  type CaptureRow,
} from '@/components/captures/capture-list';
import { PageHeader } from '@/components/page-header';
import { hasHalfNote } from '@/lib/captures/messages';
import { parseOrigen, reviewLabel } from '@/lib/captures/origen';
import { readOriginal } from '@/lib/captures/original-amount';
import { listCaptures, type CaptureEntry } from '@/lib/captures/repo';

export const dynamic = 'force-dynamic';

/** Plain, serialisable rows: the driver hands back `Date` and numeric strings. */
function toRow(entry: CaptureEntry): CaptureRow {
  const state = parseOrigen(entry.origen);
  const cantidad = Number(entry.cantidad);
  const ctx = { sinEuros: cantidad === 0, mitad: hasHalfNote(entry.detalle2) };
  return {
    id: entry.id,
    fecha: new Date(entry.fecha).toISOString(),
    tipo: entry.tipo,
    accion: entry.accion,
    que: entry.que,
    plataforma_pago: entry.plataforma_pago,
    cantidad,
    detalle1: entry.detalle1,
    detalle2: entry.detalle2,
    confianza: entry.confianza === null ? null : Number(entry.confianza),
    reasons:
      state.kind === 'pending'
        ? state.reasons.map((reason) => reviewLabel(reason, ctx))
        : [],
    original: readOriginal(entry.detalle2),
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
          <Link
            href="/records"
            className="-ml-1 inline-flex items-center gap-0.5 text-subtle transition-colors hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            Registros
          </Link>
        }
        title="Capturas"
      />
      <p className="-mt-2 mb-5 text-[13px] text-subtle">
        Movimientos guardados desde capturas de tu banco. Confirma los que estén
        bien o edítalos.
      </p>
      <CaptureList pending={pending.map(toRow)} recent={recent.map(toRow)} />
    </div>
  );
}
