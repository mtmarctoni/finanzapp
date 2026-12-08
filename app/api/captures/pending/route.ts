import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { countPendingCaptures } from '@/lib/captures/repo';

export const dynamic = 'force-dynamic';

/**
 * GET /api/captures/pending: how many screenshot captures wait for review.
 * Read by the navigation badge. A failed count is a 500 with no number, and
 * the badge keeps the last count it knew (`hooks/use-pending-captures.ts`):
 * a zero would wrongly say nothing is waiting.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const pending = await countPendingCaptures(session.user.id);
    return NextResponse.json(
      { pending },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Error counting pending captures:', error);
    return NextResponse.json(
      { error: 'No se ha podido contar las capturas' },
      { status: 500 },
    );
  }
}
