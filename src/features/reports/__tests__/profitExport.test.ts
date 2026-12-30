import { describe, expect, it } from 'vitest';
import { serializeCsv } from '@/shared/export/document';
import { buildProfitExport, isProfitExportCurrent } from '../profitExport';

describe('buildProfitExport', () => {
  it('exports summary and product rows with escaped semicolon CSV', () => {
    const doc = buildProfitExport({
      from: '2026-12-01',
      to: '2026-12-31',
      totalRevenue: 50000,
      totalRounding: 100,
      totalCOGS: 20000,
      grossProfit: 30000,
      grossMarginPct: '60',
      transactionCount: 2,
      items: [
        {
          productId: 'p1',
          sku: 'SKU-1',
          productName: '=SUM(1,2); Gula',
          quantity: 2,
          revenue: 50000,
          cogs: 20000,
          grossProfit: 30000,
        },
      ],
    });
    expect(doc.filename).toBe('laporan-laba-2026-12-01-2026-12-31');
    const csv = serializeCsv(doc);
    expect(csv).toContain('Total Penjualan;50000');
    expect(csv).toContain('SKU;Nama Produk;Qty;Penjualan;HPP;Laba Kotor');
    expect(csv).toContain(`SKU-1;"'=SUM(1,2); Gula";2;50000;20000;30000`);
  });
});

describe('isProfitExportCurrent', () => {
  const base = {
    loadedKey: '2026-12-01|2026-12-31|all',
    currentKey: '2026-12-01|2026-12-31|all',
    isLoading: false,
    isError: false,
    hasData: true,
  };

  it('allows export only when loaded summary matches the active filters', () => {
    expect(isProfitExportCurrent(base)).toBe(true);
    expect(isProfitExportCurrent({ ...base, currentKey: '2026-12-02|2026-12-31|all' })).toBe(false);
    expect(isProfitExportCurrent({ ...base, loadedKey: null })).toBe(false);
    expect(isProfitExportCurrent({ ...base, isLoading: true })).toBe(false);
    expect(isProfitExportCurrent({ ...base, isError: true })).toBe(false);
    expect(isProfitExportCurrent({ ...base, hasData: false })).toBe(false);
  });
});
