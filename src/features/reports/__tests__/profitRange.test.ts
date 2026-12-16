import { describe, expect, it } from 'vitest';
import { parseProfitRange } from '../profitRange';
import { summarizeShift } from '../shiftSummary';

describe('parseProfitRange', () => {
  it('covers the full WIB calendar day for date-only inputs', () => {
    const range = parseProfitRange('2026-12-15', '2026-12-15');
    expect(range).not.toBeNull();
    expect(range!.fromDate.toISOString()).toBe('2026-12-14T17:00:00.000Z');
    expect(range!.toDate.toISOString()).toBe('2026-12-15T16:59:59.999Z');
  });

  it('rejects reversed or invalid ranges', () => {
    expect(parseProfitRange('2026-12-16', '2026-12-15')).toBeNull();
    expect(parseProfitRange('not-a-date', '2026-12-15')).toBeNull();
    expect(parseProfitRange(null, '2026-12-15')).toBeNull();
  });
});

describe('summarizeShift', () => {
  it('totals cash, revenue, count, and payment buckets from the same rows', () => {
    const summary = summarizeShift([
      { paymentMethod: 'Tunai', totalAmount: '50000' },
      { paymentMethod: 'tunai', totalAmount: 25000 },
      { paymentMethod: 'QRIS', totalAmount: 100000 },
      { paymentMethod: 'kartu', totalAmount: 75000 },
    ]);
    expect(summary.expectedCash).toBe(75000);
    expect(summary.totalRevenue).toBe(250000);
    expect(summary.transactionCount).toBe(4);
    expect(summary.paymentBreakdown).toEqual({
      tunai: 75000,
      qris: 100000,
      kartu: 75000,
      other: 0,
    });
  });
});
