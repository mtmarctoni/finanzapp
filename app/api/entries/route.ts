import { getServerSession } from 'next-auth';
import { type NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { ITEMS_PER_PAGE } from '@/config';
import { findEntries } from '@/lib/entries/repo';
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
