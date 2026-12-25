import { fireEvent, render, screen } from '@testing-library/react';

import { OPEN_SHORTCUTS_EVENT } from '@/components/shortcuts/shortcut-events';
import { Sidebar } from '@/components/sidebar';

jest.mock('next-auth/react', () => ({
  signOut: jest.fn(),
  useSession: () => ({ status: 'authenticated', data: { user: {} } }),
}));
jest.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'dark', setTheme: jest.fn() }),
}));
jest.mock('next/navigation', () => ({
  usePathname: () => '/records',
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: jest.fn() }),
}));
jest.mock('@/hooks/use-pending-captures', () => ({
  usePendingCaptures: () => 0,
}));

it('opens the list of keys with "Atajos"', () => {
  const show = jest.fn();
  window.addEventListener(OPEN_SHORTCUTS_EVENT, show);
  render(<Sidebar />);
  fireEvent.click(screen.getByRole('button', { name: 'Atajos' }));
  window.removeEventListener(OPEN_SHORTCUTS_EVENT, show);

  expect(show).toHaveBeenCalledTimes(1);
});
