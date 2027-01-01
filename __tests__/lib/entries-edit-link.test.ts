import { editHref, listAfterEdit } from '@/lib/entries/edit-link';

/** What the edit page gets as `volver` from an address. */
const volverOf = (href: string) =>
  new URL(href, 'http://localhost').searchParams.get('volver') ?? undefined;

describe('editHref and listAfterEdit', () => {
  it.each([
    '',
    '?page=2',
    '?search=caf%C3%A9+%26+t%C3%A9&tag=ocio&tag=viaje&itemsPerPage=5&page=2',
  ])('go back to the same list: "%s"', (query) => {
    expect(listAfterEdit(volverOf(editHref('e1', query)))).toBe(
      `/records${query}`,
    );
  });

  it('keeps the short address for a list without a search', () => {
    expect(editHref('e1', '')).toBe('/edit/e1');
  });

  it('goes back to the captures', () => {
    expect(listAfterEdit('capturas')).toBe('/records/captures');
  });

  it('goes back to the same month of Recurrentes', () => {
    expect(listAfterEdit(volverOf(editHref('e1', 'mes:2027-01')))).toBe(
      '/recurring?mes=2027-01',
    );
  });

  it.each([
    'https://example.com',
    '//example.com',
    '/settings',
    '.example.com',
    'mes:2027-13',
    'mes:2027-01&x=1',
    'mes://example.com',
    ['?page=2', '?page=3'],
    undefined,
  ])('never leaves the records for %p', (volver) => {
    expect(listAfterEdit(volver)).toBe('/records');
  });
});
