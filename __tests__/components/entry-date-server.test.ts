/** @jest-environment node */
import { formTimeZone } from '@/components/entry-date';

describe('formTimeZone on the server', () => {
  it("uses the owner's zone, never the server's UTC", () => {
    expect(typeof window).toBe('undefined');
    expect(formTimeZone()).toBe('Europe/Madrid');
  });
});
