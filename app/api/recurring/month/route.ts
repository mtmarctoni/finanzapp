import { getServerSession } from 'next-auth';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { madridToday } from '@/lib/receipts/madrid-date';
import { readMonth } from '@/lib/recurring/load-month';
import { monthToShow } from '@/lib/recurring/sums';

export const dynamic = 'force-dynamic';

const unauthorized = () =>
  Response.json({ error: 'No autorizado' }, { status: 401 });

/** GET /api/recurring/month?mes=2027-01: what comes in a month. Stores nothing. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) return unauthorized();

  try {
    const today = madridToday();
    const asked = new URL(request.url).searchParams.get('mes');
    const { month } = await readMonth(
      session.user.id,
      monthToShow(asked, today),
      today,
    );
    return Response.json(month, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Error reading a month of Recurrentes:', error);
    return Response.json(
      { error: 'No se ha podido cargar el mes.' },
      { status: 500 },
    );
  }
}
