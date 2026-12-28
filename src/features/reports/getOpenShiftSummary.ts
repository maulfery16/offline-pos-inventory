/**
 * Fetches and summarizes the open cashier shift for the current device.
 */

interface ShiftPrisma {
  shiftReport: {
    findFirst: (_args: any) => Promise<{ closedAt: Date } | null>;
  };
  transaction: {
    findMany: (_args: any) => Promise<Array<{ paymentMethod: string; totalAmount: unknown }>>;
  };
  cashDrawerEntry: {
    findMany: (_args: any) => Promise<Array<{ type: string; amount: unknown }>>;
  };
}

/** Transactions and cash-drawer entries for this till since its last shift close. */
export async function getOpenShiftSummary(
  db: ShiftPrisma,
  tenantId: string,
  branchId: string,
  deviceId: string,
) {
  const lastShift = await db.shiftReport.findFirst({
    where: { tenantId, branchId, closedByDeviceId: deviceId },
    orderBy: { closedAt: 'desc' },
    select: { closedAt: true },
  });
  const since = lastShift?.closedAt ?? new Date(0);
  const [transactions, entries] = await Promise.all([
    db.transaction.findMany({
      where: {
        tenantId,
        branchId,
        deviceId,
        status: { not: 'void' },
        createdAt: { gt: since },
      },
      select: { paymentMethod: true, totalAmount: true },
    }),
    db.cashDrawerEntry.findMany({
      where: { tenantId, branchId, deviceId, createdAt: { gt: since } },
      select: { type: true, amount: true },
    }),
  ]);

  let openingCash = 0;
  let cashIn = 0;
  let cashOut = 0;
  for (const entry of entries) {
    const amount = Number(entry.amount) || 0;
    if (entry.type === 'opening') openingCash += amount;
    else if (entry.type === 'in') cashIn += amount;
    else if (entry.type === 'out') cashOut += amount;
  }

  return { since: since.toISOString(), transactions, openingCash, cashIn, cashOut };
}
