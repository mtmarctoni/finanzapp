import { GO_KEYS, NAV_ITEMS } from '@/config';

it('has a letter for every section of the side menu, and none twice', () => {
  expect(GO_KEYS.map((k) => k.href)).toEqual(
    expect.arrayContaining(NAV_ITEMS.map((i) => i.href)),
  );
  expect(new Set(GO_KEYS.map((k) => k.key)).size).toBe(GO_KEYS.length);
});
