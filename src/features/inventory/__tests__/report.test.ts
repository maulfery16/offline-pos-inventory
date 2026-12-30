import { describe, expect, it } from 'vitest';
import { buildInventoryReportCsv } from '../report';

describe('buildInventoryReportCsv', () => {
  it('writes a header and escapes product text', () => {
    const csv = buildInventoryReportCsv(
      [
        {
          productName: 'Gula, "Premium"',
          sku: 'SKU-1',
          openingQty: 1,
          inQty: 2,
          outQty: 3,
          closingQty: 0,
          inValue: 1000,
          outValue: 1500,
        },
      ],
      { from: '2026-12-01', to: '2026-12-31' },
    );
    expect(csv.split('\n')[1]).toContain('Saldo awal');
    expect(csv).toContain('Produk;SKU;Saldo awal');
    expect(csv).toContain('"Gula, ""Premium"""');
  });
});
