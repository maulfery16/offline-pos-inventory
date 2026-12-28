import { describe, expect, it } from 'vitest';
import { computeInventorySummary } from '.././stock';

const NOW = new Date('2026-12-16T10:00:00+07:00');
const DAY_MS = 24 * 60 * 60 * 1000;

describe('computeInventorySummary', () => {
  it('counts low stock for stock item types only using non-blocked batch quantity', () => {
    const products = [
      { id: 'low-stock', itemType: 'INV', reorderPoint: 5 },
      { id: 'ok-stock', itemType: 'INV', reorderPoint: 5 },
      { id: 'service', itemType: 'SRV', reorderPoint: 100 },
      { id: 'non-inv', itemType: 'NON-INV', reorderPoint: 100 },
    ];
    const batches = [
      { productId: 'low-stock', currentQty: 4, expiryDate: null, isBlocked: false },
      { productId: 'low-stock', currentQty: 100, expiryDate: null, isBlocked: true },
      { productId: 'ok-stock', currentQty: 6, expiryDate: null, isBlocked: false },
    ];

    const summary = computeInventorySummary(products, batches, NOW);

    expect(summary.lowStockCount).toBe(1);
  });

  it('does not count expired batches as available stock', () => {
    const products = [{ id: 'expired-stock', itemType: 'INV', reorderPoint: 5 }];
    const batches = [
      {
        productId: 'expired-stock',
        currentQty: 10,
        expiryDate: new Date(NOW.getTime() - DAY_MS),
        isBlocked: false,
      },
    ];

    const summary = computeInventorySummary(products, batches, NOW);

    expect(summary.lowStockCount).toBe(1);
  });

  it('counts positive-quantity batches expiring within 30 days including blocked batches', () => {
    const products = [{ id: 'p1', itemType: 'INV', reorderPoint: 0 }];
    const batches = [
      { productId: 'p1', currentQty: 4, expiryDate: new Date(NOW.getTime() + 30 * DAY_MS), isBlocked: false },
      { productId: 'p1', currentQty: 100, expiryDate: null, isBlocked: false },
      { productId: 'p1', currentQty: 6, expiryDate: new Date(NOW.getTime() + 31 * DAY_MS), isBlocked: false },
      { productId: 'p1', currentQty: 0, expiryDate: new Date(NOW.getTime() + DAY_MS), isBlocked: false },
      { productId: 'p1', currentQty: 2, expiryDate: new Date(NOW.getTime() + 5 * DAY_MS), isBlocked: true },
    ];

    const summary = computeInventorySummary(products, batches, NOW);

    expect(summary.expiringCount).toBe(2);
  });
});
