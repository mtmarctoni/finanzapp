import RecurringRecords from '@/components/recurring-records';
import { madridToday } from '@/lib/receipts/madrid-date';

/** Otherwise "today" would stay the day of the build. */
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Recurrentes | FinanzApp',
};

export default async function AllRecurringPage({
  searchParams,
}: {
  searchParams: Promise<{ pago?: string | string[] }>;
}) {
  const { pago } = await searchParams;
  const id = typeof pago === 'string' ? pago : undefined;
  // Another payment in the address starts the page again.
  return <RecurringRecords key={id} today={madridToday()} pago={id} />;
}
