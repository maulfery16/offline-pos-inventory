export interface ShiftTransactionLike {
  paymentMethod: string;
  totalAmount: unknown;
}

export interface ShiftSummary {
  expectedCash: number;
  totalRevenue: number;
  transactionCount: number;
  paymentBreakdown: { tunai: number; qris: number; kartu: number; other: number };
}

/** Single source of truth for the open-shift and closed-shift numbers. */
export function summarizeShift(transactions: ShiftTransactionLike[]): ShiftSummary {
  const paymentBreakdown = { tunai: 0, qris: 0, kartu: 0, other: 0 };
  let totalRevenue = 0;

  for (const tx of transactions) {
    const amount = Number(tx.totalAmount) || 0;
    totalRevenue += amount;
    const method = String(tx.paymentMethod ?? '').toLowerCase();
    if (method === 'tunai') paymentBreakdown.tunai += amount;
    else if (method === 'qris') paymentBreakdown.qris += amount;
    else if (method === 'kartu') paymentBreakdown.kartu += amount;
    else paymentBreakdown.other += amount;
  }

  return {
    expectedCash: paymentBreakdown.tunai,
    totalRevenue,
    transactionCount: transactions.length,
    paymentBreakdown,
  };
}
