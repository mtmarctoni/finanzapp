import { getServerSession } from 'next-auth';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { rowSchema } from '@/lib/recurring/request';
import { changeRow } from '@/lib/recurring/save-month';

/**
 * PUT /api/recurring/month/row: "Este mes no" and "No es este" in one row, and
 * the way back from both.
 */
export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) {
    return Response.json({ error: 'No autorizado' }, { status: 401 });
  }
  const body = rowSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: 'Datos no válidos' }, { status: 400 });
  }

  try {
    return (await changeRow(body.data, session.user.id))
      ? Response.json({ success: true })
      : Response.json(
          { error: 'La lista ha cambiado. Revísala otra vez.' },
          { status: 404 },
        );
  } catch (error) {
    console.error('Error changing a row of Recurrentes:', error);
    return Response.json(
      { error: 'No se ha podido guardar. Inténtalo otra vez.' },
      { status: 500 },
    );
  }
}
