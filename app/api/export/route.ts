import { getServerSession } from 'next-auth';
import * as XLSX from 'xlsx';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { APP_NAME } from '@/config';
import { exportEntries } from '@/lib/entries/repo';
import { parseTagMatch, parseTagParams } from '@/lib/search-text';
import { formatDate } from '@/lib/utils';

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user.id) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
      });
    }
    const userId = session.user.id;
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') ?? '';
    const accion = searchParams.get('accion') ?? '';
    const from = searchParams.get('from') ?? '';
    const to = searchParams.get('to') ?? '';
    const tags = parseTagParams(searchParams.getAll('tag'));
    const tagMatch = parseTagMatch(searchParams.get('tagMatch'));

    const entries = await exportEntries(
      { search, accion, from, to, tags, tagMatch },
      userId,
    );

    // Format data for Excel
    const data = entries.map((entry) => ({
      Fecha: formatDate(entry.fecha, true), // Include time information
      Tipo: entry.tipo,
      Acción: entry.accion,
      Qué: entry.que,
      'Plataforma pago': entry.plataforma_pago,
      // NUMERIC arrives as a string; a number keeps the cell numeric.
      Cantidad: Number(entry.cantidad),
      Nota: entry.detalle1 ?? '',
      Comercio: entry.detalle2 ?? '',
      Etiquetas: entry.tags.join(', '),
      Dato: entry.dato_valor === null ? '' : Number(entry.dato_valor),
      Unidad: entry.dato_unidad ?? '',
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty-string quien in DB must still fall back to 'Yo' in the export
      Quién: entry.quien || 'Yo',
    }));

    // Create workbook and worksheet
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(data);

    // Add worksheet to workbook with file name the current timestamp
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '')
      .replace(/Z/g, '')
      .replace(/-/g, '');
    const fileName = `${timestamp}-${APP_NAME}`;
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Finanzas');

    // Generate buffer
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    // Set headers for file download
    return new Response(buffer, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fileName}.xlsx"`,
      },
    });
  } catch (error) {
    console.error('Export Error:', error);
    return new Response(JSON.stringify({ error: 'Failed to export data' }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }
}
