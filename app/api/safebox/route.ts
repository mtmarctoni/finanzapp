import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { getSafebox } from '@/lib/safeboxActions';

export async function GET() {
  const session = await getServerSession(authOptions);

  if (!session?.user.id) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  try {
    const state = await getSafebox({ user: { id: session.user.id } });
    return NextResponse.json(state);
  } catch (error) {
    console.error('Error fetching the safebox:', error);
    return NextResponse.json(
      { error: 'Failed to fetch the safebox' },
      { status: 500 },
    );
  }
}
