interface ShiftPrisma {
  shiftReport: {
    findFirst: (_args: any) => Promise<{ closedAt: Date } | null>;
  };
  transaction: {
    findMany: (_args: any) => Promise<Array<{ paymentMethod: string; totalAmount: unknown }>>;
  };
}

/** Transactions for this till since its last shift close. */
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
  const transactions = await db.transaction.findMany({
    where: {
      tenantId,
      branchId,
      deviceId,
      createdAt: { gt: since },
    },
    select: { paymentMethod: true, totalAmount: true },
  });
  return { since: since.toISOString(), transactions };
}
