/** @jest-environment node */
import { getServerSession } from 'next-auth';
import { renderToStaticMarkup } from 'react-dom/server';

import RecordsPage from '@/app/records/page';
import { listEntryTags } from '@/lib/entries/repo';

jest.mock('next-auth');
jest.mock('@/lib/entries/repo', () => ({ listEntryTags: jest.fn() }));
jest.mock('@/components/captures/captures-link', () => ({
  CapturesLink: () => null,
}));

/** See __tests__/app/new-page-receipt-params.test.tsx for the `mock` prefix. */
const mockCaptured: {
  tagOptions?: string[];
  tableParams?: Record<string, unknown>;
} = {};

jest.mock('@/components/search-filter', () => ({
  SearchFilter: ({ tagOptions }: { tagOptions?: string[] }) => {
    mockCaptured.tagOptions = tagOptions;
    return <div data-testid="search-filter" />;
  },
}));
jest.mock('@/components/finance-table', () => ({
  __esModule: true,
  default: ({ searchParams }: { searchParams?: Record<string, unknown> }) => {
    mockCaptured.tableParams = searchParams;
    return <div data-testid="finance-table" />;
  },
}));

// next-auth only loads in the node environment, so the page renders to HTML.
async function renderPage(
  params: Record<string, string | string[]> = {},
): Promise<string> {
  return renderToStaticMarkup(
    await RecordsPage({ searchParams: Promise.resolve(params) }),
  );
}

function exportUrl(html: string): URL {
  const href = /href="(\/api\/export[^"]*)"/.exec(html)?.[1] ?? '';
  return new URL(href.replaceAll('&amp;', '&'), 'http://localhost');
}

beforeEach(() => {
  mockCaptured.tagOptions = undefined;
  mockCaptured.tableParams = undefined;
  (getServerSession as jest.Mock).mockResolvedValue({
    user: { id: 'user-1' },
  });
});

describe('/records', () => {
  it('passes the tags of the records to the search bar', async () => {
    (listEntryTags as jest.Mock).mockResolvedValue(['Viaje']);

    await renderPage();

    expect(listEntryTags).toHaveBeenCalledWith('user-1');
    expect(mockCaptured.tagOptions).toEqual(['Viaje']);
  });

  it('still renders when loading the tags fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    (listEntryTags as jest.Mock).mockRejectedValue(new Error('db down'));

    const html = await renderPage();

    expect(html).toContain('data-testid="search-filter"');
    expect(html).toContain('data-testid="finance-table"');
    expect(mockCaptured.tagOptions).toEqual([]);
    errorSpy.mockRestore();
  });

  it('carries every tag and the match mode to the table and the export', async () => {
    (listEntryTags as jest.Mock).mockResolvedValue([]);

    const html = await renderPage({ tag: ['Viaje', 'Japón'], tagMatch: 'any' });

    expect(mockCaptured.tableParams).toMatchObject({
      tag: ['Viaje', 'Japón'],
      tagMatch: 'any',
    });
    const url = exportUrl(html);
    expect(url.searchParams.getAll('tag')).toEqual(['Viaje', 'Japón']);
    expect(url.searchParams.get('tagMatch')).toBe('any');
  });

  it('keeps a single tag link working', async () => {
    (listEntryTags as jest.Mock).mockResolvedValue([]);

    await renderPage({ tag: 'Viaje' });

    expect(mockCaptured.tableParams).toMatchObject({ tag: ['Viaje'] });
    expect(mockCaptured.tableParams).not.toHaveProperty('tagMatch');
  });
});
