import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { WHATS_NEW } from '@/config/whats-new';
import { isCalendarDate, madridToday } from '@/lib/receipts/madrid-date';

const dates = WHATS_NEW.map((release) => release.date);

describe('the list of Novedades', () => {
  it('has real dates, and none after today', () => {
    const wrong = dates.filter(
      (date) => !isCalendarDate(date) || date > madridToday(),
    );
    expect(wrong).toEqual([]);
  });

  it('starts with the newest release', () => {
    expect(dates).toEqual(dates.toSorted().toReversed());
  });

  it('says in one to five lines what each release brings', () => {
    const wrong = WHATS_NEW.filter(({ added, improved, fixed }) => {
      const lines = [added, improved, fixed].flatMap((group) => group ?? []);
      return lines.length < 1 || lines.length > 5;
    });
    expect(wrong).toEqual([]);
  });

  it('gives each release of a day its own title', () => {
    const names = WHATS_NEW.map(({ date, title }) => `${date} ${title}`);
    expect(names).toEqual([...new Set(names)]);
  });

  it('links only to screens that exist', () => {
    const missing = WHATS_NEW.flatMap(({ href }) => href ?? []).filter(
      (href) => !existsSync(join(process.cwd(), 'app', href, 'page.tsx')),
    );
    expect(missing).toEqual([]);
  });
});
