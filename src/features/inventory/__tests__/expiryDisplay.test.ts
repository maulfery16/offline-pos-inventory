import { describe, expect, it } from 'vitest';
import {
  expiryDateOnly,
  expiryDaysLeft,
  expiryStatus,
} from '../expiryDisplay';

describe('expiry display helpers', () => {
  it('compares expiry dates by WIB calendar day, not browser-local time of day', () => {
    expect(expiryDaysLeft('2026-12-29', new Date('2026-12-29T12:00:00+07:00'))).toBe(0);
    expect(expiryDaysLeft('2026-12-29', new Date('2026-12-29T18:00:00Z'))).toBe(-1);
    expect(expiryDaysLeft('2026-12-30', new Date('2026-12-29T23:30:00+07:00'))).toBe(1);
  });

  it('parses the leading date portion without timezone shifting', () => {
    expect(expiryDateOnly('2026-12-29T00:00:00+07:00')).toBe('2026-12-29');
    expect(expiryDateOnly('2026-12-29T00:00:00.000Z')).toBe('2026-12-29');
    expect(expiryDateOnly('bukan-tanggal')).toBeNull();
  });

  it('maps thresholds to the same status keys and labels used by the page and export', () => {
    expect(expiryStatus(true, -1)).toEqual({ key: 'blocked', label: 'Diblokir' });
    expect(expiryStatus(false, -1).label).toBe('Kritis');
    expect(expiryStatus(false, 0).label).toBe('Hari terakhir');
    expect(expiryStatus(false, 7).label).toBe('Prioritas');
    expect(expiryStatus(false, 8).label).toBe('Perhatian');
    expect(expiryStatus(false, 30).label).toBe('Perhatian');
    expect(expiryStatus(false, 31).label).toBe('Normal');
    expect(expiryStatus(false, null).label).toBe('Tidak diketahui');
  });
});
