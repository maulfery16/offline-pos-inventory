/**
 * Aggregates shift revenue, expected cash, and payment-method breakdowns.
 */

export interface ShiftTransactionLike {
  paymentMethod: string;
  totalAmount: unknown;
}

export interface ShiftSummary {
  expectedCash: number;
  totalRevenue: number;
  transactionCount: number;
  paymentBreakdown: { cash: number; qris: number; card: number; other: number };
}

/** Single source of truth for the open-shift and closed-shift numbers. */
export function summarizeShift(transactions: ShiftTransactionLike[]): ShiftSummary {
  const paymentBreakdown = { cash: 0, qris: 0, card: 0, other: 0 };
  let totalRevenue = 0;

  for (const tx of transactions) {
    const amount = Number(tx.totalAmount) || 0;
    totalRevenue += amount;
    const method = String(tx.paymentMethod ?? '').toLowerCase();
    if (method === 'tunai') paymentBreakdown.cash += amount;
    else if (method === 'qris') paymentBreakdown.qris += amount;
    else if (method === 'kartu') paymentBreakdown.card += amount;
    else paymentBreakdown.other += amount;
  }

  return {
    expectedCash: paymentBreakdown.cash,
    totalRevenue,
    transactionCount: transactions.length,
    paymentBreakdown,
  };
}
