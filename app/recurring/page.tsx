import { MonthView } from '@/components/recurring/month-view';
import { madridToday } from '@/lib/receipts/madrid-date';
import { monthToShow, shiftMonth } from '@/lib/recurring/sums';

/** Otherwise "today" would stay the day of the build. */
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Recurrentes | FinanzApp',
};

/** The last month that opens, counted from the one of today. */
const MONTHS_AHEAD = 60;

export default async function RecurringPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string | string[] }>;
}) {
  const { mes } = await searchParams;
  const today = madridToday();
  return (
    <MonthView
      mes={monthToShow(mes, today)}
      last={shiftMonth(today.slice(0, 7), MONTHS_AHEAD)}
    />
  );
}
