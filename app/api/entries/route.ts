import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import { type NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { ITEMS_PER_PAGE } from '@/config';
import { deleteEntriesByIds, findEntries } from '@/lib/entries/repo';
import { parseTagMatch, parseTagParams } from '@/lib/search-text';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const search = searchParams.get('search') ?? '';
  const accion = searchParams.get('accion') ?? '';
  const tipo = searchParams.get('tipo') ?? '';
  const que = searchParams.get('que') ?? '';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const tags = parseTagParams(searchParams.getAll('tag'));
  const tagMatch = parseTagMatch(searchParams.get('tagMatch'));
  const minAmountParam = searchParams.get('minAmount');
  const maxAmountParam = searchParams.get('maxAmount');
  const minAmount = minAmountParam ? Number(minAmountParam) : undefined;
  const maxAmount = maxAmountParam ? Number(maxAmountParam) : undefined;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty param must fall back to '1'; '' would make parseInt yield NaN
  const page = parseInt(searchParams.get('page') || '1', 10);
  const itemsPerPage = parseInt(
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty param must fall back to default; '' would make parseInt yield NaN
    searchParams.get('itemsPerPage') || ITEMS_PER_PAGE.toString(),
    10,
  );
  const sortBy = searchParams.get('sortBy') ?? '';
  const sortOrder = searchParams.get('sortOrder') ?? '';

  const session = await getServerSession(authOptions);

  if (!session?.user.id) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  try {
    const filters = {
      search,
      accion,
      tipo,
      que,
      minAmount,
      maxAmount,
      from,
      to,
      tags,
      tagMatch,
      page,
      itemsPerPage,
      sortBy,
      sortOrder,
    };

    const result = await findEntries(filters, session.user.id);
    // console.log('result', result)
    return NextResponse.json({
      data: result.entries,
      totalItems: result.total,
      totalPages: result.totalPages,
      currentPage: page,
    });
  } catch (error) {
    console.error('Error fetching entries:', error);
    return NextResponse.json(
      { error: 'Failed to fetch entries' },
      { status: 500 },
    );
  }
}

/**
 * Deletes the signed-in user's entries with the given ids. The records table
 * calls it when an undo window ends, which can happen on any page: a server
 * action only works on a page that imports it, so a plain route is used.
 */
export async function DELETE(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const ids =
    body && typeof body === 'object' && 'ids' in body ? body.ids : null;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !ids.every((id): id is string => typeof id === 'string' && id !== '')
  ) {
    return NextResponse.json(
      { error: 'Expected a non-empty list of ids' },
      { status: 400 },
    );
  }

  try {
    await deleteEntriesByIds(ids, session.user.id, { via: 'app' });
    revalidatePath('/');
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting entries:', error);
    return NextResponse.json(
      { error: 'Failed to delete entries' },
      { status: 500 },
    );
  }
}
