/**
 * Assigns per-branch POS quick-grid order with insert-and-shift semantics.
 * Callers must run inside a Prisma transaction and ensure the productBranch row exists.
 */
import type { Prisma } from '@prisma/client';

export interface ApplyBranchQuickOrderInput {
  tenantId: string;
  branchId: string;
  productId: string;
  /** 1..9999 or null to remove from the quick grid. */
  quickOrder: number | null;
}

/**
 * Sets one product's quick order for a branch. Clears the product's old slot,
 * then shifts all other orders at/after the target up by one, leaving gaps
 * allowed. Uses a per-branch advisory xact lock.
 */
export async function applyBranchQuickOrder(
  tx: Prisma.TransactionClient,
  input: ApplyBranchQuickOrderInput,
): Promise<number | null> {
  const { tenantId, branchId, productId, quickOrder } = input;

  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtext(${`quick-order:${tenantId}:${branchId}`}))
  `;

  const current = await tx.productBranch.findUnique({
    where: { tenantId_branchId_productId: { tenantId, branchId, productId } },
    select: { id: true, quickOrder: true },
  });
  if (!current) throw new Error('PRODUCT_BRANCH_NOT_FOUND');

  if (quickOrder === null) {
    if (current.quickOrder !== null) {
      await tx.productBranch.update({
        where: { id: current.id },
        data: { quickOrder: null },
      });
    }
    return null;
  }

  const previousOrder = current.quickOrder;
  if (previousOrder === quickOrder) return quickOrder;

  // Free the old slot first so unique index never collides during shifts.
  if (previousOrder !== null) {
    await tx.productBranch.update({
      where: { id: current.id },
      data: { quickOrder: null },
    });
  }

  const rows = await tx.productBranch.findMany({
    where: {
      tenantId,
      branchId,
      quickOrder: { gte: quickOrder },
      NOT: { id: current.id },
    },
    orderBy: { quickOrder: 'desc' },
    select: { id: true, quickOrder: true },
  });
  for (const row of rows) {
    if (row.quickOrder == null) continue;
    await tx.productBranch.update({
      where: { id: row.id },
      data: { quickOrder: row.quickOrder + 1 },
    });
  }

  await tx.productBranch.update({
    where: { id: current.id },
    data: { quickOrder },
  });
  return quickOrder;
}
