import { describe, expect, it } from 'vitest';
import { buildStockCountCsv, buildStockCountSheetHtml } from '../stockCountSheet';

describe('buildStockCountSheetHtml', () => {
  it('escapes product text before writing it into the print window', () => {
    const html = buildStockCountSheetHtml({
      date: '2026-12-12',
      rows: [
        {
          productName: '<img src=x onerror=alert(1)>',
          sku: 'SKU-1',
          category: 'Minuman',
          rack: 'A1',
          batchNumber: 'B-1',
          expiryDate: null,
          systemQty: 3,
        },
      ],
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
  });

  it('leaves a physical column for the counter to fill by hand', () => {
    const html = buildStockCountSheetHtml({
      date: '2026-12-12',
      rows: [
        {
          productName: 'Gula',
          sku: 'SKU-9',
          category: null,
          rack: null,
          batchNumber: 'B-9',
          expiryDate: null,
          systemQty: 10,
        },
      ],
    });
    expect(html).toContain('Fisik');
    expect(html).toContain('10');
  });
});

describe('buildStockCountCsv', () => {
  it('escapes commas and quotes for spreadsheet import', () => {
    const csv = buildStockCountCsv([
      {
        productName: 'Gula, "Premium"',
        sku: 'SKU-9',
        category: 'Sembako',
        rack: 'A1',
        batchNumber: 'B-9',
        expiryDate: null,
        systemQty: 10,
      },
    ]);
    expect(csv).toContain('"Gula, ""Premium"""');
    expect(csv).toContain('Barang;SKU;Kategori;Rak;Batch;Kedaluwarsa;Stok sistem;Fisik;Selisih');
    expect(csv.split('\n')[0]).toContain('Fisik');
  });
});
