import { describe, expect, it } from 'vitest';
import { buildSalesByItemCsv } from '../salesByItemCsv';

describe('buildSalesByItemCsv', () => {
  it('escapes cells, neutralizes formulas, and rounds money', () => {
    const csv = buildSalesByItemCsv(
      '2026-12-01',
      '2026-12-31',
      { totalQty: 3, totalRevenue: 30000, totalCogs: 10000, totalGrossProfit: 20000 },
      [
        {
          sku: 'SKU-1',
          productName: '=SUM(1,2)',
          qty: 3,
          transactionCount: 2,
          revenue: 30000,
          cogs: 0.1,
          grossProfit: 29999.9,
          marginPct: 99.99,
        },
      ],
    );
    expect(csv).toContain('Tanggal;2026-12-01 s/d 2026-12-31');
    expect(csv).toContain('SKU;Produk;Qty;Transaksi;Penjualan;HPP;Laba Kotor;Margin (%)');
    expect(csv).toContain(`SKU-1;"'=SUM(1,2)";3;2;30000;0.1;29999.9;99.99`);
  });

  it('still exports summary and header with zero rows', () => {
    const csv = buildSalesByItemCsv(
      '2026-12-01',
      '2026-12-31',
      { totalQty: 0, totalRevenue: 0, totalCogs: 0, totalGrossProfit: 0 },
      [],
    );
    expect(csv).toContain('Total qty;0');
    expect(csv).toContain('SKU;Produk;Qty;Transaksi;Penjualan;HPP;Laba Kotor;Margin (%)');
  });
});
