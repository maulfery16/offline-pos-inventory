import { describe, expect, it } from 'vitest';
import { defaultReportRange, wibDate } from '../reportRange';

describe('wibDate', () => {
  it('rolls the date forward on the WIB boundary', () => {
    // 2026-12-31 20:00 UTC = 2027-01-01 03:00 WIB
    expect(wibDate(Date.UTC(2026, 11, 31, 20, 0, 0))).toBe('2027-01-01');
  });
});

describe('defaultReportRange', () => {
  it('returns today and 6 days ago in WIB', () => {
    expect(defaultReportRange(Date.UTC(2026, 11, 27, 0, 0, 0))).toEqual({
      from: '2026-12-21',
      to: '2026-12-27',
    });
  });

  it('crosses a month boundary correctly', () => {
    expect(defaultReportRange(Date.UTC(2026, 11, 2, 0, 0, 0))).toEqual({
      from: '2026-11-26',
      to: '2026-12-02',
    });
  });
});
