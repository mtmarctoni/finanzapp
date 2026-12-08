import { getServerSession } from 'next-auth';
import { type NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { getPool } from '@/lib/db';
import { withPaymentCounts } from '@/lib/entries/payments';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  // Authenticate the user before performing any database work. This route
  // previously interpolated the `id` path parameter directly into a SQL
  // string and exposed every user's entries — both issues are fixed below
  // by using a parameterized query and scoping by `user_id`.
  const session = await getServerSession(authOptions);
  if (!session?.user.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const userId = session.user.id;

  const pool = getPool();

  try {
    const { rows } = await pool.query(
      `SELECT id, fecha, tipo, accion, que, plataforma_pago, cantidad,
              detalle1, detalle2, quien, tags, dato_valor, dato_unidad,
              created_at, updated_at, user_id
         FROM finance_entries
        WHERE id = $1 AND user_id = $2
        LIMIT 1`,
      [id, userId],
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Entry not found' }, { status: 404 });
    }

    const [entry] = await withPaymentCounts(
      rows as { id: string }[],
      userId,
      pool,
    );
    return NextResponse.json(entry);
  } catch (error) {
    console.error('Database Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch entry' },
      { status: 500 },
    );
  }
}
