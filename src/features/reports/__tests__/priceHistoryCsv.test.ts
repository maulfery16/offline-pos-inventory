import { describe, expect, it } from 'vitest';
import { buildPriceHistoryCsv } from '../priceHistoryCsv';

describe('buildPriceHistoryCsv', () => {
  it('escapes cells and neutralizes formulas', () => {
    const csv = buildPriceHistoryCsv('2026-12-01', '2026-12-31', [
      {
        changedAt: '2026-12-27T07:30:00.000Z',
        productSku: 'SKU-1',
        productName: '=SUM(1,2)',
        branchName: 'Cabang, A',
        oldPrice: 10000,
        newPrice: 12500,
        source: 'edit',
        referenceLabel: null,
        changedBy: 'Budi',
      },
    ]);
    expect(csv).toContain('Tanggal,2026-12-01 s/d 2026-12-31');
    expect(csv).toContain('Tanggal,SKU,Produk,Cabang,Harga Lama,Harga Baru,Perubahan,Sumber,Oleh,Referensi');
    expect(csv).toContain(`"'=SUM(1,2)"`);
    expect(csv).toContain('"Cabang, A"');
    expect(csv).toContain('12500');
  });

  it('rounds the change to 2 decimals', () => {
    const csv = buildPriceHistoryCsv('2026-12-01', '2026-12-31', [
      {
        changedAt: '2026-12-27T07:30:00.000Z',
        productSku: 'SKU-2',
        productName: 'Float Item',
        branchName: null,
        oldPrice: 0.1,
        newPrice: 0.3,
        source: 'edit',
        referenceLabel: null,
        changedBy: null,
      },
    ]);
    expect(csv).not.toContain('0.19999999999999998');
    expect(csv).toContain(',0.2,');
  });
});
