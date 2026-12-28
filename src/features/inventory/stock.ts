/**
 * Computes inventory summaries, low-stock counts, and expiry windows.
 */

import { ITEM_TYPE } from '@/shared/constants/itemType';
import { wibDay } from './expiryGuard';

export const EXPIRY_WINDOW_DAYS = 30;

export interface SummaryProduct {
  id: string;
  itemType: string;
  reorderPoint: number;
}

export interface SummaryBatch {
  productId: string;
  currentQty: number;
  expiryDate: Date | null;
  isBlocked: boolean;
}

export interface InventorySummary {
  lowStockCount: number;
  expiringCount: number;
}

/**
 * Computes inventory value, batch counts, product counts, low-stock, and expiring-soon totals.
 *
 * @param products - Inventory products.
 * @param batches - Inventory batches.
 * @param now - Reference time for expiry calculations.
 * @returns Aggregated inventory summary.
 */
export function computeInventorySummary(
  products: SummaryProduct[],
  batches: SummaryBatch[],
  now: Date,
): InventorySummary {
  const qtyByProduct = new Map<string, number>();
  const today = wibDay(now);
  for (const batch of batches) {
    if (batch.isBlocked) continue;
    if (batch.expiryDate && wibDay(batch.expiryDate) < today) continue;
    qtyByProduct.set(
      batch.productId,
      (qtyByProduct.get(batch.productId) ?? 0) + batch.currentQty,
    );
  }

  let lowStockCount = 0;
  for (const product of products) {
    if (product.itemType === ITEM_TYPE.SRV || product.itemType === ITEM_TYPE.NON_INV) continue;
    if ((qtyByProduct.get(product.id) ?? 0) <= product.reorderPoint) {
      lowStockCount++;
    }
  }

  const deadline = now.getTime() + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  let expiringCount = 0;
  for (const batch of batches) {
    if (batch.currentQty <= 0 || !batch.expiryDate) continue;
    if (batch.expiryDate.getTime() <= deadline) expiringCount++;
  }

  return { lowStockCount, expiringCount };
}
