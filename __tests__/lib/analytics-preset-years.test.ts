import { getPresetYears } from '@/lib/analytics-charts';

describe('getPresetYears', () => {
  const now = new Date(2026, 11, 6);

  it('returns the years that have entries, newest first', () => {
    expect(getPresetYears([2019, 2021, 2020], now)).toEqual([2021, 2020, 2019]);
  });

  it('follows the data rather than the calendar', () => {
    // A history that stopped years ago still offers its own years, not 2026.
    expect(getPresetYears([2017, 2018], now)).toEqual([2018, 2017]);
  });

  it('drops duplicate years', () => {
    expect(getPresetYears([2024, 2025, 2024, 2025], now)).toEqual([2025, 2024]);
  });

  it('keeps only the four most recent years', () => {
    expect(getPresetYears([2020, 2021, 2022, 2023, 2024, 2025], now)).toEqual([
      2025, 2024, 2023, 2022,
    ]);
  });

  it('falls back to the last three calendar years before data arrives', () => {
    expect(getPresetYears([], now)).toEqual([2026, 2025, 2024]);
  });

  it('does not mutate its input', () => {
    const years = [2023, 2025, 2024];
    getPresetYears(years, now);
    expect(years).toEqual([2023, 2025, 2024]);
  });
});
