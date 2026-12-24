import { act, fireEvent, render, screen } from '@testing-library/react';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import type { NextRouter } from 'next/router';
import { use, useState } from 'react';

import {
  GoLink,
  PageChangeProvider,
  useGoTo,
} from '@/components/shortcuts/page-change';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

/** The pages that were asked for, by address. Each one waits until it is let in. */
const arrive = new Map<string, () => void>();

/** Like the app: the old page stays on screen until the next one is there. */
function Page() {
  const [page, setPage] = useState<Promise<string> | string>('/records');
  mockPush.mockImplementation((href: string) =>
    setPage(
      new Promise((resolve) => {
        arrive.set(href, () => resolve(href));
      }),
    ),
  );
  return <p>{typeof page === 'string' ? page : use(page)}</p>;
}

function GoButton({ href }: { href: string }) {
  const goTo = useGoTo();
  return (
    <button type="button" onClick={() => goTo(href)}>
      Ir a {href}
    </button>
  );
}

/** Outside the bundler, next/link follows no click without this router. */
const linkRouter = { prefetch: async () => {} } as unknown as NextRouter;

const app = (content: React.ReactNode) => (
  <RouterContext value={linkRouter}>
    <PageChangeProvider>
      <main>
        <Page />
      </main>
      {content}
    </PageChangeProvider>
  </RouterContext>
);

const main = () => screen.getByRole('main');
const click = async (name: string) =>
  await act(async () => fireEvent.click(screen.getByText(name)));
const letIn = async (href: string) =>
  await act(async () => arrive.get(href)?.());

beforeEach(() => {
  arrive.clear();
  mockPush.mockReset();
});

it('marks the page as busy until the next one is there', async () => {
  render(app(<GoButton href="/edit/1" />));
  expect(main()).not.toHaveAttribute('aria-busy');

  await click('Ir a /edit/1');
  expect(main()).toHaveTextContent('/records');
  expect(main()).toHaveAttribute('aria-busy', 'true');

  await letIn('/edit/1');
  expect(main()).toHaveTextContent('/edit/1');
  expect(main()).not.toHaveAttribute('aria-busy');
});

it('waits for the last page when two were asked for', async () => {
  render(
    app(
      <>
        <GoButton href="/records?page=2" />
        <GoButton href="/dashboard" />
      </>,
    ),
  );
  await click('Ir a /records?page=2');
  await click('Ir a /dashboard');
  await letIn('/records?page=2');
  expect(main()).toHaveAttribute('aria-busy', 'true');
  await letIn('/dashboard');
  expect(main()).toHaveTextContent('/dashboard');
  expect(main()).not.toHaveAttribute('aria-busy');
});

it('stays marked when the link closes the window it is in', async () => {
  function RecordWindow() {
    const [open, setOpen] = useState(true);
    if (!open) return null;
    return (
      <GoLink href="/records?tag=GSX" onClick={() => setOpen(false)}>
        GSX
      </GoLink>
    );
  }
  render(app(<RecordWindow />));
  await click('GSX');
  expect(screen.queryByText('GSX')).toBeNull();
  expect(mockPush.mock.calls).toEqual([['/records?tag=GSX']]);
  expect(main()).toHaveAttribute('aria-busy', 'true');
  await letIn('/records?tag=GSX');
  expect(main()).not.toHaveAttribute('aria-busy');
});

it('leaves a link that opens another tab to the browser', () => {
  render(app(<GoLink href="/records?tag=GSX">GSX</GoLink>));
  const link = screen.getByRole('link', { name: 'GSX' });
  expect(link).toHaveAttribute('href', '/records?tag=GSX');
  // jsdom would try to open the address.
  link.addEventListener('click', (event) => event.preventDefault());
  fireEvent.click(link, { metaKey: true });
  expect(mockPush).not.toHaveBeenCalled();
  expect(main()).not.toHaveAttribute('aria-busy');
});
