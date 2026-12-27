import { summarizeShift } from './shiftSummary';

export interface CashEntryLike {
  type: string;
  amount: unknown;
}

export interface CashTransactionLike {
  paymentMethod: string;
  totalAmount: unknown;
}

export interface CashShiftLike {
  expectedCash: unknown;
  physicalCash: unknown;
  variance: unknown;
}

export interface CashSummary {
  openingCash: number;
  cashIn: number;
  cashOut: number;
  cashSales: number;
  totalRevenue: number;
  transactionCount: number;
  paymentBreakdown: { tunai: number; qris: number; kartu: number };
  shiftCount: number;
  expectedCash: number;
  physicalCash: number;
  variance: number;
}

const num = (value: unknown): number => Number(value) || 0;

/** Cash-drawer KPIs for a report range: drawer entries, non-void sales, closed shifts. */
export function summarizeCashDrawer(
  entries: CashEntryLike[],
  transactions: CashTransactionLike[],
  shifts: CashShiftLike[],
): CashSummary {
  let openingCash = 0;
  let cashIn = 0;
  let cashOut = 0;
  for (const entry of entries) {
    const amount = num(entry.amount);
    if (entry.type === 'opening') openingCash += amount;
    else if (entry.type === 'in') cashIn += amount;
    else if (entry.type === 'out') cashOut += amount;
  }

  const sales = summarizeShift(transactions);

  let expectedCash = 0;
  let physicalCash = 0;
  let variance = 0;
  for (const shift of shifts) {
    expectedCash += num(shift.expectedCash);
    physicalCash += num(shift.physicalCash);
    variance += num(shift.variance);
  }

  return {
    openingCash,
    cashIn,
    cashOut,
    cashSales: sales.paymentBreakdown.tunai,
    totalRevenue: sales.totalRevenue,
    transactionCount: sales.transactionCount,
    paymentBreakdown: {
      tunai: sales.paymentBreakdown.tunai,
      qris: sales.paymentBreakdown.qris,
      kartu: sales.paymentBreakdown.kartu,
    },
    shiftCount: shifts.length,
    expectedCash,
    physicalCash,
    variance,
  };
}
