import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { KeyboardShortcuts } from '@/components/shortcuts/keyboard-shortcuts';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u-1' } } }),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
const mockOpenQuickAdd = jest.fn();
jest.mock('@/components/quick-add/quick-add-context', () => ({
  useQuickAdd: () => ({ open: mockOpenQuickAdd }),
}));

const onSearch = jest.fn();

function Records({ search = '' }: { search?: string }) {
  const [text, setText] = useState(search);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text);
      }}
    >
      <input
        aria-label="Buscar registros"
        data-shortcut="search"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </form>
  );
}

const app = (page: React.ReactNode, leaving?: boolean) => (
  <>
    <main aria-busy={leaving}>{page}</main>
    <KeyboardShortcuts />
  </>
);
const greyBoxes = <div aria-busy="true" aria-label="Cargando registros" />;

const focused = () => document.activeElement ?? document.body;
const tap = (key: string) => fireEvent.keyDown(focused(), { key });
/** jsdom puts no letters into a field by itself. */
const type = (text: string) => {
  for (const key of text) tap(key);
  fireEvent.input(focused(), { target: { value: text } });
};
const searchField = () => screen.getByLabelText('Buscar registros');

/** Shows a page and waits until the listener has seen it. */
async function show(
  rerender: (ui: React.ReactNode) => void,
  page: React.ReactNode,
) {
  await act(async () => rerender(app(page)));
}

beforeEach(() => {
  onSearch.mockReset();
  mockOpenQuickAdd.mockReset();
});

describe('B on a page that is still loading', () => {
  it('keeps the text for the search field and presses no other key', async () => {
    const { rerender } = render(app(greyBoxes));
    expect(tap('b')).toBe(false);
    type('nómina');
    expect(mockOpenQuickAdd).not.toHaveBeenCalled();
    await show(rerender, <Records />);

    expect(searchField()).toHaveFocus();
    expect(searchField()).toHaveValue('nómina');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    fireEvent.submit(searchField());
    expect(onSearch.mock.calls).toEqual([['nómina']]);
  });

  it('searches when Enter was the last key', async () => {
    const { rerender } = render(app(greyBoxes));
    tap('b');
    type('nómina');
    tap('Enter');
    await show(rerender, <Records />);
    expect(onSearch.mock.calls).toEqual([['nómina']]);
  });

  it('selects the search that is already there when nothing was typed', async () => {
    const { rerender } = render(app(greyBoxes));
    tap('/');
    await show(rerender, <Records search="luz" />);
    const field = searchField() as HTMLInputElement;
    expect(field).toHaveFocus();
    expect(field).toHaveValue('luz');
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 3]);
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('gives the keys back when the page has no search field', async () => {
    const { rerender } = render(app(greyBoxes));
    tap('b');
    await show(rerender, <p>Perfil</p>);
    expect(screen.queryByRole('textbox')).toBeNull();
    tap('n');
    expect(mockOpenQuickAdd).toHaveBeenCalledTimes(1);
  });

  it('gives the keys back when the focus goes somewhere else', async () => {
    const { rerender } = render(
      app(
        <>
          {greyBoxes}
          <button type="button">Menú</button>
        </>,
      ),
    );
    tap('b');
    act(() => screen.getByText('Menú').focus());
    expect(screen.queryByRole('textbox')).toBeNull();
    await show(rerender, <Records />);
    expect(searchField()).not.toHaveFocus();
  });

  it('waits for the next page while the old one is still on screen', async () => {
    const { rerender } = render(app(<Records />, true));
    tap('b');
    expect(searchField()).not.toHaveFocus();
    type('eth');
    await show(rerender, <Records search="luz" />);
    expect(searchField()).toHaveFocus();
    expect(searchField()).toHaveValue('eth');
  });
});

it('does not wait for a row that is being saved', () => {
  render(
    app(
      <ul>
        <li data-shortcut-row aria-busy="true" />
      </ul>,
    ),
  );
  expect(tap('b')).toBe(true);
  tap('n');
  expect(mockOpenQuickAdd).toHaveBeenCalledTimes(1);
});
