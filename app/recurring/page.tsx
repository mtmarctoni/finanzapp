import RecurringRecords from '@/components/recurring-records';
import { madridToday } from '@/lib/receipts/madrid-date';

/** Otherwise "today" would stay the day of the build. */
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Recurrentes | FinanzApp',
};

export default function RecurringPage() {
  return <RecurringRecords today={madridToday()} />;
}
