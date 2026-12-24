import { fireEvent, render, screen, within } from '@testing-library/react';
import { usePathname, useSearchParams } from 'next/navigation';

import { SearchFilter } from '@/components/search-filter';

jest.mock('next/navigation', () => ({
  useSearchParams: jest.fn(),
  usePathname: jest.fn(),
}));

const mockGoTo = jest.fn();
jest.mock('@/components/shortcuts/page-change', () => ({
  useGoTo: () => mockGoTo,
}));

const TAGS = ['Butano', 'Gasolina', 'Gas natural', 'Japón'];

describe('SearchFilter tag suggestions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (usePathname as jest.Mock).mockReturnValue('/records');
    withUrl('');
  });

  function withUrl(url: string) {
    (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams(url));
  }

  const box = () =>
    screen.getByRole<HTMLInputElement>('combobox', {
      name: 'Buscar registros',
    });
  const type = (value: string) =>
    fireEvent.change(box(), { target: { value } });
  const list = () =>
    screen.queryByRole('listbox', { name: 'Etiquetas sugeridas' });
  const shownList = () =>
    screen.getByRole('listbox', { name: 'Etiquetas sugeridas' });
  const pushedUrls = () => mockGoTo.mock.calls.map((c) => c[0] as string);
  const lastParams = () =>
    new URLSearchParams(pushedUrls().at(-1)?.split('?')[1]);

  it('lists the matching tags as tags', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');

    const options = within(shownList()).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Etiqueta: Gasolina',
      'Etiqueta: Gas natural',
    ]);
    expect(
      screen.getByRole('option', { name: 'Etiqueta: Gasolina' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['no tag matches', TAGS, 'zzz'],
    ['there are no tags', [], 'ga'],
    ['only 1 character is typed', TAGS, 'g'],
  ])('shows no list when %s', (_label, tagOptions, text) => {
    render(<SearchFilter tagOptions={tagOptions} />);
    type(text);

    expect(list()).not.toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(box()).toHaveAttribute('aria-expanded', 'false');
  });

  it('adds a clicked tag and keeps the other words in one navigation', () => {
    withUrl('page=4&tag=Japón');
    render(<SearchFilter tagOptions={TAGS} />);
    type('repsol but');

    const option = screen.getByRole('option', { name: 'Etiqueta: Butano' });
    fireEvent.mouseDown(option);
    fireEvent.click(option);

    expect(mockGoTo).toHaveBeenCalledTimes(1);
    const params = lastParams();
    expect(params.getAll('tag')).toEqual(['Japón', 'Butano']);
    expect(params.get('search')).toBe('repsol');
    expect(params.get('page')).toBe('1');
    expect(params.has('tagMatch')).toBe(false);
    expect(box().value).toBe('repsol');
    expect(list()).not.toBeInTheDocument();
  });

  it('keeps tagMatch=any when a tag is added', () => {
    withUrl('tag=A&tag=B&tagMatch=any');
    render(<SearchFilter tagOptions={TAGS} />);
    type('buta');
    fireEvent.click(screen.getByRole('option', { name: 'Etiqueta: Butano' }));

    expect(lastParams().getAll('tag')).toEqual(['A', 'B', 'Butano']);
    expect(lastParams().get('tagMatch')).toBe('any');
  });

  it('deletes search when the picked word was the only one', () => {
    withUrl('search=old');
    render(<SearchFilter tagOptions={TAGS} />);
    type('but');
    fireEvent.click(screen.getByRole('option', { name: 'Etiqueta: Butano' }));

    expect(lastParams().has('search')).toBe(false);
    expect(lastParams().getAll('tag')).toEqual(['Butano']);
  });

  it('picks the highlighted tag with ArrowDown and Enter, without submitting', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('luz ga');

    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });

    expect(mockGoTo).toHaveBeenCalledTimes(1);
    expect(lastParams().getAll('tag')).toEqual(['Gas natural']);
    expect(lastParams().get('search')).toBe('luz');
  });

  it('wraps the highlight around both ends', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');
    const [first, second] = screen.getAllByRole('option');

    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(second).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(first).toHaveAttribute('aria-selected', 'true');
  });

  it('submits as before with Enter and nothing highlighted', () => {
    withUrl('page=3');
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');

    fireEvent.submit(screen.getByRole('search'));

    expect(mockGoTo).toHaveBeenCalledTimes(1);
    expect(lastParams().get('search')).toBe('ga');
    expect(lastParams().has('tag')).toBe(false);
    expect(lastParams().get('page')).toBe('1');
    expect(list()).not.toBeInTheDocument();
  });

  it('does not pick on Enter when nothing is highlighted', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');

    const enter = fireEvent.keyDown(box(), { key: 'Enter' });

    // Not prevented: the browser goes on to submit the form.
    expect(enter).toBe(true);
    expect(mockGoTo).not.toHaveBeenCalled();
  });

  it('closes on Escape and keeps the text', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');

    fireEvent.keyDown(box(), { key: 'Escape' });

    expect(list()).not.toBeInTheDocument();
    expect(box().value).toBe('ga');
    expect(mockGoTo).not.toHaveBeenCalled();

    type('gas');
    expect(list()).toBeInTheDocument();
  });

  it('closes on blur', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');

    fireEvent.blur(box());

    expect(list()).not.toBeInTheDocument();
  });

  it('opens again on ArrowDown after it was closed', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(list()).not.toBeInTheDocument();

    fireEvent.keyDown(box(), { key: 'ArrowDown' });

    expect(list()).toBeInTheDocument();
    expect(box()).toHaveAttribute(
      'aria-activedescendant',
      screen.getAllByRole('option')[0].id,
    );
  });

  it('leaves ↓ alone when that search is already applied', () => {
    withUrl('search=ga');
    render(<SearchFilter tagOptions={TAGS} />);

    expect(fireEvent.keyDown(box(), { key: 'ArrowDown' })).toBe(true);
    expect(list()).not.toBeInTheDocument();
  });

  it('leaves ↓ alone after a submit, before the address has the search', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');
    fireEvent.submit(screen.getByRole('search'));

    expect(fireEvent.keyDown(box(), { key: 'ArrowDown' })).toBe(true);
    expect(list()).not.toBeInTheDocument();

    type('gas');
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(fireEvent.keyDown(box(), { key: 'ArrowDown' })).toBe(false);
    expect(list()).toBeInTheDocument();
  });

  it('shows nothing once 20 tags are picked', () => {
    const picked = Array.from({ length: 20 }, (_, i) => `tag=t${i}`).join('&');
    withUrl(picked);
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');

    expect(list()).not.toBeInTheDocument();
  });

  it('leaves out a tag already picked', () => {
    withUrl('tag=Gasolina');
    render(<SearchFilter tagOptions={TAGS} />);
    type('ga');

    expect(
      within(shownList())
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Etiqueta: Gas natural']);
  });

  it('wires the combobox ARIA attributes to the list and the highlight', () => {
    render(<SearchFilter tagOptions={TAGS} />);
    expect(box()).toHaveAttribute('aria-autocomplete', 'list');
    expect(box()).toHaveAttribute('aria-expanded', 'false');

    type('ga');
    const listbox = shownList();
    expect(box()).toHaveAttribute('aria-expanded', 'true');
    expect(box()).toHaveAttribute('aria-controls', listbox.id);
    expect(box()).not.toHaveAttribute('aria-activedescendant');

    const [first, second] = within(listbox).getAllByRole('option');
    expect(first).toHaveAttribute('aria-selected', 'false');

    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box()).toHaveAttribute('aria-activedescendant', first.id);
    expect(first).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box()).toHaveAttribute('aria-activedescendant', second.id);
    expect(first).toHaveAttribute('aria-selected', 'false');
    expect(second).toHaveAttribute('aria-selected', 'true');
  });
});
