/**
 * Aggregates cash-drawer entries, payment breakdowns, and shift totals for the cash report.
 */

export interface CashEntryGroup {
  type: string;
  amount: unknown;
}

export interface CashTransactionGroup {
  paymentMethod: string;
  totalAmount: unknown;
  count: number;
}

export interface CashShiftGroup {
  expectedCash: unknown;
  physicalCash: unknown;
  variance: unknown;
  count: number;
}

export interface CashSummary {
  openingCash: number;
  cashIn: number;
  cashOut: number;
  cashSales: number;
  totalRevenue: number;
  transactionCount: number;
  paymentBreakdown: { cash: number; qris: number; card: number };
  shiftCount: number;
  expectedCash: number;
  physicalCash: number;
  variance: number;
}

const num = (value: unknown): number => Number(value) || 0;

/**
 * Cash-drawer KPIs for a report range, built from DB aggregates:
 * drawer entries grouped by type, non-void sales grouped by payment method,
 * and shift-report totals.
 */
export function summarizeCashGroups(
  entries: CashEntryGroup[],
  transactions: CashTransactionGroup[],
  shift: CashShiftGroup,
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

  let totalRevenue = 0;
  let transactionCount = 0;
  const paymentBreakdown = { cash: 0, qris: 0, card: 0 };
  for (const group of transactions) {
    const amount = num(group.totalAmount);
    const count = Number(group.count) || 0;
    totalRevenue += amount;
    transactionCount += count;
    const method = String(group.paymentMethod ?? '').toLowerCase();
    if (method === 'tunai') paymentBreakdown.cash += amount;
    else if (method === 'qris') paymentBreakdown.qris += amount;
    else if (method === 'kartu') paymentBreakdown.card += amount;
  }

  return {
    openingCash,
    cashIn,
    cashOut,
    cashSales: paymentBreakdown.cash,
    totalRevenue,
    transactionCount,
    paymentBreakdown,
    shiftCount: Number(shift.count) || 0,
    expectedCash: num(shift.expectedCash),
    physicalCash: num(shift.physicalCash),
    variance: num(shift.variance),
  };
}
