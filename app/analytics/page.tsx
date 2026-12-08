import { Suspense } from 'react';

import AnalyticsPageContent from '@/components/analytics-page-content';
import { AnalyticsSkeleton } from '@/components/analytics/analytics-skeleton';

export const dynamic = 'force-dynamic';

export default async function AnalyticsPage() {
  return (
    <Suspense fallback={<AnalyticsSkeleton />}>
      <AnalyticsPageContent />
    </Suspense>
  );
}
