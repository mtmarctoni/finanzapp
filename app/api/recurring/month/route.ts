import { getServerSession } from 'next-auth';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { madridToday } from '@/lib/receipts/madrid-date';
import { readMonth } from '@/lib/recurring/load-month';
import { saveSchema, undoSchema } from '@/lib/recurring/request';
import { FIRST_DAY } from '@/lib/recurring/rhythm';
import { saveMonth, undoMonth } from '@/lib/recurring/save-month';
import { monthToShow } from '@/lib/recurring/sums';

export const dynamic = 'force-dynamic';

const unauthorized = () =>
  Response.json({ error: 'No autorizado' }, { status: 401 });
const invalidBody = () =>
  Response.json({ error: 'Datos no válidos' }, { status: 400 });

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

/** POST /api/recurring/month: "Guardar". Stores all of it, or nothing. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) return unauthorized();
  const body = saveSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return invalidBody();

  const today = madridToday();
  const firstDay = `${body.data.mes}-01`;
  if (firstDay < FIRST_DAY || firstDay > today) {
    return Response.json(
      { error: 'Este mes todavía no se puede guardar.' },
      { status: 422 },
    );
  }
  try {
    const saved = await saveMonth(body.data, session.user.id, today);
    return saved
      ? Response.json(saved)
      : Response.json(
          { error: 'La lista ha cambiado. Revísala y guarda otra vez.' },
          { status: 409 },
        );
  } catch (error) {
    console.error('Error saving a month of Recurrentes:', error);
    return Response.json(
      { error: 'No se ha podido guardar. Inténtalo otra vez.' },
      { status: 500 },
    );
  }
}

/** DELETE /api/recurring/month: "Deshacer", with what the save answered. */
export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) return unauthorized();
  const body = undoSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return invalidBody();

  try {
    await undoMonth(body.data, session.user.id);
    return Response.json({ success: true });
  } catch (error) {
    console.error('Error undoing a month of Recurrentes:', error);
    return Response.json(
      { error: 'No se ha podido deshacer.' },
      { status: 500 },
    );
  }
}
