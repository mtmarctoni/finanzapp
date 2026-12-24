import { render, screen } from '@testing-library/react';

import { SaveHint } from '@/components/shortcuts/save-hint';

function onPlatform(platform: string) {
  jest.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
}

afterEach(() => jest.restoreAllMocks());

it.each([
  ['MacIntel', '⌘↵'],
  ['Win32', 'Ctrl ↵'],
  ['Linux x86_64', 'Ctrl ↵'],
])('on %s it reads %s', (platform, text) => {
  onPlatform(platform);
  render(<SaveHint />);
  expect(screen.getByText(text)).toBeInTheDocument();
});

it('does not change the name of the button', () => {
  onPlatform('MacIntel');
  render(
    <button type="button">
      Guardar
      <SaveHint />
    </button>,
  );
  expect(screen.getByRole('button', { name: 'Guardar' })).toHaveTextContent(
    '⌘↵',
  );
});
