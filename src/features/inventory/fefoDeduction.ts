/**
 * FEFO batch deduction calculations for inventory sales.
 */

import type { ItemType } from '@/shared/constants/itemType';

export interface FefoBatch {
  id: string;
  currentQty: number;
  unitCost: number;
}

export interface FefoDeduction {
  batchId: string;
  qtyDeducted: number;
  costApplied: number;
}

// SRV and NON-INV do not touch physical stock — no batch is deducted.
const NON_STOCK_ITEM_TYPES: string[] = ['SRV', 'NON-INV'];

/**
 * Pure FEFO decision: given a product, the sold quantity, and batches already
 * sorted by expiry (FEFO), return the per-batch deductions to persist.
 * Batches with non-positive stock (legacy oversell artifacts) are skipped.
 */
export function applyFefoDeduction(
  product: { itemType: ItemType | string },
  transactionQty: number,
  batches: FefoBatch[],
): FefoDeduction[] {
  if (NON_STOCK_ITEM_TYPES.includes(product.itemType)) return [];

  const deductions: FefoDeduction[] = [];
  let remaining = transactionQty;

  for (const batch of batches) {
    if (remaining <= 0) break;
    const available = Math.max(0, Number(batch.currentQty));
    if (available === 0) continue;
    const qtyDeducted = Math.min(available, remaining);
    deductions.push({ batchId: batch.id, qtyDeducted, costApplied: Number(batch.unitCost) });
    remaining -= qtyDeducted;
  }

  return deductions;
}
