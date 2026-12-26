import { getServerSession } from 'next-auth';
import { type NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import type { BillValue } from '@/lib/safebox/bills';
import { CreateSafeboxMovementSchema } from '@/lib/safebox/validation';
import { createSafeboxMovement } from '@/lib/safeboxActions';

/** Never says how much there is. */
function whyRefused(short: BillValue | 'total'): string {
  const missing =
    short === 'total' ? 'tanto dinero' : `tantos billetes de ${short} €`;
  return `No hay ${missing} según lo anotado. Cuenta la caja antes de retirar.`;
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user.id) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = CreateSafeboxMovementSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Invalid movement data',
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
        { status: 400 },
      );
    }

    const result = await createSafeboxMovement(parsed.data, {
      user: { id: session.user.id },
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: whyRefused(result.short), reason: 'not-enough' },
        { status: 409 },
      );
    }

    return NextResponse.json({ id: result.id }, { status: 201 });
  } catch (error) {
    console.error('Error creating safebox movement:', error);
    return NextResponse.json(
      { error: 'Failed to create safebox movement' },
      { status: 500 },
    );
  }
}
