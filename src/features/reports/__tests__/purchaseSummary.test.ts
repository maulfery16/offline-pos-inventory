import { describe, expect, it } from 'vitest';
import { summarizePurchases } from '../purchaseSummary';

describe('summarizePurchases', () => {
  it('aggregates receipts per supplier and per item, sums posted credits', () => {
    const result = summarizePurchases(
      [
        {
          supplierId: 's1',
          supplier: { name: 'PT A' },
          batches: [
            { productId: 'p1', initialQty: 10, unitCost: '1000', product: { sku: 'A1', name: 'Item A' } },
            { productId: 'p2', initialQty: 5, unitCost: 2000, product: { sku: 'B1', name: 'Item B' } },
          ],
        },
        {
          supplierId: 's2',
          supplier: { name: 'PT B' },
          batches: [
            { productId: 'p1', initialQty: 4, unitCost: 1500, product: { sku: 'A1', name: 'Item A' } },
          ],
        },
      ],
      [
        { id: 'c1', documentNumber: 'RET-1', supplierName: 'PT A', creditDate: '2026-12-20T00:00:00.000Z', totalCost: '3000' },
        { id: 'c2', documentNumber: 'RET-2', supplierName: 'PT B', creditDate: '2026-12-22T00:00:00.000Z', totalCost: 500 },
      ],
    );

    expect(result.summary).toEqual({
      invoiceCount: 2,
      totalQty: 19,
      totalCogs: 26000,
      returnCount: 2,
      totalReturns: 3500,
    });
    expect(result.perSupplier).toEqual([
      { supplierId: 's1', supplierName: 'PT A', invoiceCount: 1, totalQty: 15, totalCogs: 20000 },
      { supplierId: 's2', supplierName: 'PT B', invoiceCount: 1, totalQty: 4, totalCogs: 6000 },
    ]);
    expect(result.perItem).toEqual([
      { productId: 'p1', sku: 'A1', productName: 'Item A', qty: 14, totalCogs: 16000 },
      { productId: 'p2', sku: 'B1', productName: 'Item B', qty: 5, totalCogs: 10000 },
    ]);
    expect(result.returns.map((r) => r.id)).toEqual(['c2', 'c1']);
  });

  it('returns zeros for empty inputs', () => {
    const result = summarizePurchases([], []);
    expect(result.summary).toEqual({
      invoiceCount: 0,
      totalQty: 0,
      totalCogs: 0,
      returnCount: 0,
      totalReturns: 0,
    });
    expect(result.perSupplier).toEqual([]);
    expect(result.perItem).toEqual([]);
    expect(result.returns).toEqual([]);
  });

  it('rounds monetary sums to 2 decimals so float artifacts do not leak', () => {
    const result = summarizePurchases(
      [
        {
          supplierId: 's1',
          supplier: { name: 'PT A' },
          batches: [
            { productId: 'p1', initialQty: 7, unitCost: '19.99', product: { sku: 'A1', name: 'Item A' } },
          ],
        },
      ],
      [],
    );
    expect(result.summary.totalCogs).toBe(139.93);
    expect(result.perSupplier[0]?.totalCogs).toBe(139.93);
    expect(result.perItem[0]?.totalCogs).toBe(139.93);
  });
});
