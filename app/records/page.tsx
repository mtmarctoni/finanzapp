import { FileDown } from 'lucide-react';
import { getServerSession } from 'next-auth';
import { Suspense } from 'react';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { CapturesLink } from '@/components/captures/captures-link';
import FinanceTable from '@/components/finance-table';
import { PageHeader } from '@/components/page-header';
import { SearchFilter } from '@/components/search-filter';
import { TableSkeleton } from '@/components/table-skeleton';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DEFAULT_ACCION_FILTER, ITEMS_PER_PAGE } from '@/config';
import { listEntryTags } from '@/lib/entries/repo';
import { parseTagMatch, parseTagParams } from '@/lib/search-text';

export const dynamic = 'force-dynamic';

/** The tags the tag sheet offers. A failed lookup leaves the sheet empty, not the page. */
async function loadTagOptions(): Promise<string[]> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user.id) return [];
    return await listEntryTags(session.user.id);
  } catch (error) {
    console.error('Error loading tags:', error);
    return [];
  }
}

export default async function RecordsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    search?: string;
    accion?: string;
    from?: string;
    to?: string;
    tag?: string | string[];
    tagMatch?: string;
    page?: string;
    itemsPerPage?: string;
    sortBy?: string;
    sortOrder?: string;
  }>;
}) {
  const {
    search = '',
    accion = DEFAULT_ACCION_FILTER,
    from = '',
    to = '',
    tag,
    tagMatch,
    page = '1',
    itemsPerPage = String(ITEMS_PER_PAGE),
    sortBy,
    sortOrder,
  } = (await searchParams) ?? {};

  const tags = parseTagParams(tag);
  const anyTag = parseTagMatch(tagMatch) === 'any' && tags.length > 1;
  const tagOptions = await loadTagOptions();

  const filterParams = {
    search,
    accion,
    from,
    to,
    tag: tags,
    ...(anyTag ? { tagMatch: 'any' } : {}),
    page,
    itemsPerPage,
    ...(sortBy ? { sortBy } : {}),
    ...(sortOrder ? { sortOrder } : {}),
  };

  const exportParams = new URLSearchParams();
  if (search) exportParams.set('search', search);
  if (from) exportParams.set('from', from);
  if (to) exportParams.set('to', to);
  for (const name of tags) exportParams.append('tag', name);
  if (anyTag) exportParams.set('tagMatch', 'any');
  if (accion && accion !== 'todos') exportParams.set('accion', accion);

  return (
    <div data-wide-page>
      <PageHeader
        title="Registros"
        actions={
          <>
            <CapturesLink />
            <Button
              asChild
              variant="secondary"
              size="icon"
              className="border border-hairline"
            >
              <a
                href={`/api/export?${exportParams.toString()}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Exportar Excel"
                title="Exportar Excel"
              >
                <FileDown className="!size-[18px]" />
              </a>
            </Button>
          </>
        }
      />

      <Suspense
        fallback={<Skeleton className="mb-4 h-[104px] w-full rounded-[20px]" />}
      >
        <SearchFilter tagOptions={tagOptions} />
      </Suspense>

      <div className="pt-5 md:pt-0">
        <Suspense fallback={<TableSkeleton />}>
          <FinanceTable searchParams={filterParams} />
        </Suspense>
      </div>
    </div>
  );
}
