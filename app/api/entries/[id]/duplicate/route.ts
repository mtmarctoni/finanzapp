import { getServerSession } from 'next-auth';
import { type NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { duplicateEntryById } from '@/lib/entries/repo';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);

  if (!session?.user.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const userId = session.user.id;

  try {
    const entry = await duplicateEntryById(id, userId, { via: 'duplicate' });

    if (!entry) {
      return NextResponse.json(
        { error: 'Entry not found or access denied' },
        { status: 404 },
      );
    }

    return NextResponse.json(entry);
  } catch (error) {
    console.error('Database Error:', error);
    return NextResponse.json(
      { error: 'Failed to duplicate entry' },
      { status: 500 },
    );
  }
}
