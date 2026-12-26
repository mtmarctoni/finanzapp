/** @jest-environment node */

import { keptText } from '@/lib/entries/kept-text';

describe('keptText', () => {
  it.each([
    [
      'a text without anything special',
      '{"importe":15,"comercio":"Repsol"}',
      '{"importe":15,"comercio":"Repsol"}',
    ],
    ['a NUL character', 'a\0b', 'ab'],
    [
      'a key after a line break',
      `{"frase":"usa\\nfa_agent_${'a'.repeat(64)} ya"}`,
      '{"frase":"usa\\nfa_*** ya"}',
    ],
    ['a short word that starts like a key', 'fa_mi', 'fa_mi'],
  ])('%s', (_name, text, kept) => {
    expect(keptText(text)).toBe(kept);
  });

  it('leaves no letter of a key that the cut goes through', () => {
    const kept = keptText(`${'.'.repeat(3_990)}fa_agent_${'a'.repeat(64)}`);
    expect(kept).toBe(`${'.'.repeat(3_990)}fa_***`);
  });

  it('keeps at most 4,000 characters', () => {
    expect(keptText('b'.repeat(5_000))).toBe('b'.repeat(4_000));
  });
});
