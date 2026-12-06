import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { countPendingCaptures } from '@/lib/captures/repo';

export const dynamic = 'force-dynamic';

/**
 * GET /api/captures/pending: how many screenshot captures wait for review.
 * Read by the navigation badge, so it fails soft: an error reads as zero
 * rather than breaking the navigation.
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
    return NextResponse.json({ pending: 0 }, { status: 500 });
  }
}
