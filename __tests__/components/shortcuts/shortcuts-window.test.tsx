import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';
import { openShortcuts } from '@/components/shortcuts/shortcut-events';
import { ShortcutsWindow } from '@/components/shortcuts/shortcuts-window';
import { GO_KEYS } from '@/config';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u-1' } } }),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: jest.fn() }),
}));

function onPlatform(platform: string) {
  jest.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
}

function renderPage() {
  render(
    <>
      <input aria-label="Nota" />
      <KeyboardShortcuts />
      <ShortcutsWindow />
    </>,
  );
}

const list = () => screen.queryByRole('dialog', { name: 'Atajos de teclado' });

/** The keys and the text of one line, as they are read. */
const line = (text: string) =>
  within(screen.getByRole('dialog')).getByText(text).parentElement?.textContent;

afterEach(() => jest.restoreAllMocks());

it('opens with ? and lists every page with its letter', () => {
  renderPage();
  expect(list()).not.toBeInTheDocument();
  expect(fireEvent.keyDown(document.body, { key: '?', shiftKey: true })).toBe(
    false,
  );
  expect(list()).toBeInTheDocument();
  expect(list()).toHaveFocus();
  for (const { key, name } of GO_KEYS) {
    expect(line(name)).toContain(`G${key.toUpperCase()}`);
  }
  expect(line('Mostrar u ocultar la caja')).toContain('M');
  expect(line('Página o mes anterior y siguiente')).toContain('⇧←⇧→');
  expect(line('Marcar (en Recurrentes)')).toContain('Espacio');
});

it('leaves ? to a field', () => {
  renderPage();
  expect(fireEvent.keyDown(screen.getByLabelText('Nota'), { key: '?' })).toBe(
    true,
  );
  expect(list()).not.toBeInTheDocument();
});

it('opens from the side menu too, and closes with Esc', () => {
  renderPage();
  act(() => openShortcuts());
  expect(list()).toBeInTheDocument();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  expect(list()).not.toBeInTheDocument();
});

it.each([
  ['MacIntel', '⌘↵', '⌘Z'],
  ['Win32', 'Ctrl ↵', 'Ctrl Z'],
])('on %s it reads %s and %s', (platform, save, undo) => {
  onPlatform(platform);
  renderPage();
  act(() => openShortcuts());
  expect(line('Guardar')).toContain(save);
  expect(line('Deshacer')).toContain(undo);
});
