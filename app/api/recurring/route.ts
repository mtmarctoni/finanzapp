import { getServerSession } from 'next-auth';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { countedEntries } from '@/lib/entries/payments';
import { madridToday } from '@/lib/receipts/madrid-date';
import { toRecord } from '@/lib/recurring/record';
import {
  createPayment,
  deletePayment,
  listPayments,
  updatePayment,
  type Refusal,
} from '@/lib/recurring/repo';
import {
  changedPaymentSchema,
  newPaymentSchema,
} from '@/lib/recurring/request';
import { ensureCategory } from '@/lib/server-data';

/**
 * Register a newly written `tipo` in the canonical `categories` table so it
 * becomes selectable in the "categoria" dropdown on both /records and /recurring.
 *
 * Best-effort by design: the recurring record has already been saved at this
 * point, so a category-index failure must not fail the request.
 */
async function provisionCategory(userId: string, tipo: string) {
  try {
    await ensureCategory(userId, tipo);
  } catch (error) {
    console.error('Failed to provision category:', error);
  }
}

/**
 * Parse a JSON object request body, or return null when the body is not valid
 * JSON or not an object, so callers can answer with a 400 instead of a 500.
 */
async function readJsonObject(request: Request) {
  try {
    const body = await request.json();
    return body !== null && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

/** The user of the session. It never comes from the request. */
async function sessionUserId(): Promise<string | undefined> {
  const session = await getServerSession(authOptions);
  return session?.user.id;
}

const unauthorized = () =>
  Response.json({ error: 'Unauthorized' }, { status: 401 });

const invalidBody = () =>
  Response.json({ error: 'Invalid JSON body' }, { status: 400 });

/** A 400 with the first reason of the schema. */
const invalidPayment = (error: { issues: { message: string }[] }) =>
  Response.json({ error: error.issues[0].message }, { status: 400 });

const refused = ({ error, status }: Refusal) =>
  Response.json({ error }, { status });

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();

    const [payments, counted] = await Promise.all([
      listPayments(userId),
      countedEntries(userId),
    ]);
    const today = madridToday();
    return Response.json(
      payments.map((payment) =>
        toRecord(payment, counted.get(payment.id) ?? [], today),
      ),
    );
  } catch (error) {
    console.error('Error fetching recurring records:', error);
    return Response.json(
      { error: 'Failed to fetch recurring records' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const body = await readJsonObject(request);
    if (!body) return invalidBody();
    const parsed = newPaymentSchema.safeParse(body);
    if (!parsed.success) return invalidPayment(parsed.error);

    const result = await createPayment(parsed.data, userId);
    if ('error' in result) return refused(result);
    await provisionCategory(userId, parsed.data.tipo);
    return Response.json(result);
  } catch (error) {
    console.error('Error adding recurring record:', error);
    return Response.json(
      { error: 'Failed to add recurring record' },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const body = await readJsonObject(request);
    if (!body) return invalidBody();
    const parsed = changedPaymentSchema.safeParse(body);
    if (!parsed.success) return invalidPayment(parsed.error);

    const { id, ...input } = parsed.data;
    const result = await updatePayment(id, input, userId, madridToday());
    if ('error' in result) return refused(result);
    await provisionCategory(userId, input.tipo);
    return Response.json(result);
  } catch (error) {
    console.error('Error updating recurring record:', error);
    return Response.json(
      { error: 'Failed to update recurring record' },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const body = await readJsonObject(request);
    if (!body) return invalidBody();

    if (!(await deletePayment(body.id, userId))) {
      return refused({ error: 'Este pago ya no existe.', status: 404 });
    }
    return Response.json({ id: body.id });
  } catch (error) {
    console.error('Error deleting recurring record:', error);
    return Response.json(
      { error: 'Failed to delete recurring record' },
      { status: 500 },
    );
  }
}
