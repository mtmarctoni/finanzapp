import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  QuickAddProvider,
  useQuickAdd,
} from '@/components/quick-add/quick-add-context';

let mockPathname = '/dashboard';
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }));
jest.mock('@/components/quick-add/quick-add-sheet', () => ({
  QuickAddSheet: ({ open }: { open: boolean }) =>
    open ? <p>Nuevo registro</p> : null,
}));

function OpenButton() {
  const { open } = useQuickAdd();
  return (
    <button type="button" onClick={open}>
      Abrir
    </button>
  );
}

const app = () => (
  <QuickAddProvider>
    <OpenButton />
  </QuickAddProvider>
);

/** Opens the window on /dashboard. The result moves the app to another page. */
function openWindow() {
  mockPathname = '/dashboard';
  const { rerender } = render(app());
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  expect(screen.getByText('Nuevo registro')).toBeInTheDocument();
  return (pathname: string) => {
    mockPathname = pathname;
    rerender(app());
  };
}

// The AI and the receipt photo also go to /new, but they close the window.
it.each(['/records', '/new'])(
  'stays open when %s was asked for before and arrives late',
  (pathname) => {
    const goTo = openWindow();
    goTo(pathname);
    expect(screen.getByText('Nuevo registro')).toBeInTheDocument();
  },
);

it('closes with the back button of the browser', () => {
  openWindow();
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(screen.queryByText('Nuevo registro')).toBeNull();
});
