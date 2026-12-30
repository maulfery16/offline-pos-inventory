import { describe, expect, it } from 'vitest';
import { buildPurchaseCsv } from '../purchaseCsv';

describe('buildPurchaseCsv', () => {
  it('escapes commas and neutralizes formulas in item rows', () => {
    const csv = buildPurchaseCsv({
      from: '2026-12-01',
      to: '2026-12-31',
      summary: { invoiceCount: 1, totalQty: 5, totalCogs: 5000, returnCount: 0, totalReturns: 0 },
      perItem: [{ productId: 'p1', sku: 'A1', productName: '=SUM(1,2)', qty: 5, totalCogs: 5000 }],
    });
    expect(csv).toContain('Total pembelian;5000');
    expect(csv).toContain('SKU;Nama Item;Qty;Total HPP');
    expect(csv).toContain(`A1;"'=SUM(1,2)";5;5000`);
  });
});
