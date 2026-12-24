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

/** Opens the window on /dashboard. The answer moves the app to another page. */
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

it('stays open when a page that was asked for before arrives late', () => {
  const goTo = openWindow();
  goTo('/records');
  expect(screen.getByText('Nuevo registro')).toBeInTheDocument();
});

it('closes on the page where the AI and the receipt photo send you', () => {
  const goTo = openWindow();
  goTo('/new');
  expect(screen.queryByText('Nuevo registro')).toBeNull();
});

it('closes with the back button of the browser', () => {
  openWindow();
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(screen.queryByText('Nuevo registro')).toBeNull();
});
