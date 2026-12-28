import { describe, expect, it } from 'vitest';
import { summarizeCashGroups } from '../cashSummary';

describe('summarizeCashGroups', () => {
  it('separates opening/in/out and payment buckets; sums shift variance', () => {
    const summary = summarizeCashGroups(
      [
        { type: 'opening', amount: '100000' },
        { type: 'in', amount: 50000 },
        { type: 'out', amount: '20000' },
        { type: 'unknown', amount: 999 },
      ],
      [
        { paymentMethod: 'Tunai', totalAmount: 80000, count: 2 },
        { paymentMethod: 'qris', totalAmount: '30000', count: 1 },
      ],
      { expectedCash: '180000', physicalCash: 175000, variance: '-5000', count: 2 },
    );
    expect(summary).toEqual({
      openingCash: 100000,
      cashIn: 50000,
      cashOut: 20000,
      cashSales: 80000,
      totalRevenue: 110000,
      transactionCount: 3,
      paymentBreakdown: { tunai: 80000, qris: 30000, kartu: 0 },
      shiftCount: 2,
      expectedCash: 180000,
      physicalCash: 175000,
      variance: -5000,
    });
  });

  it('returns zeros for empty groups', () => {
    expect(
      summarizeCashGroups([], [], { expectedCash: null, physicalCash: null, variance: null, count: 0 }),
    ).toEqual({
      openingCash: 0,
      cashIn: 0,
      cashOut: 0,
      cashSales: 0,
      totalRevenue: 0,
      transactionCount: 0,
      paymentBreakdown: { tunai: 0, qris: 0, kartu: 0 },
      shiftCount: 0,
      expectedCash: 0,
      physicalCash: 0,
      variance: 0,
    });
  });
});
