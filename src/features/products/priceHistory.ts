/**
 * Records product selling-price changes in price history.
 */

import type { Prisma } from '@prisma/client';
import { roundMoney } from '@/shared/utils/currency';

export type PriceHistorySource = 'create' | 'edit' | 'inbound';

export interface PriceHistoryChange {
  tenantId: string;
  branchId: string | null;
  productId: string;
  oldPrice: number;
  newPrice: number;
  source: PriceHistorySource;
  referenceId?: string | null;
  referenceLabel?: string | null;
  changedBy?: string | null;
}

interface PriceHistoryTx {
  priceHistory: {
    create: (_args: { data: Prisma.PriceHistoryUncheckedCreateInput }) => Promise<unknown>;
  };
}

/** True only when the rounded price actually changes. */
export function shouldRecordPriceChange(oldPrice: number, newPrice: number): boolean {
  return roundMoney(oldPrice) !== roundMoney(newPrice);
}

/** Insert a price-history row inside the caller's transaction; false when unchanged. */
export async function recordPriceChange(tx: PriceHistoryTx, input: PriceHistoryChange): Promise<boolean> {
  if (!shouldRecordPriceChange(input.oldPrice, input.newPrice)) return false;
  await tx.priceHistory.create({
    data: {
      tenantId: input.tenantId,
      branchId: input.branchId,
      productId: input.productId,
      oldPrice: roundMoney(input.oldPrice),
      newPrice: roundMoney(input.newPrice),
      source: input.source,
      referenceId: input.referenceId ?? null,
      referenceLabel: input.referenceLabel ?? null,
      changedBy: input.changedBy ?? null,
    },
  });
  return true;
}
