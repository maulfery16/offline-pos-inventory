import { describe, expect, it } from 'vitest';
import { serializeCsv } from '@/shared/export/document';
import { buildStockCardExport } from '../stockCardExport';

describe('buildStockCardExport', () => {
  it('exports every movement column with semicolon CSV and escaped notes', () => {
    const doc = buildStockCardExport({
      productName: 'Gula; Premium',
      sku: 'SKU-9',
      from: '2026-12-01',
      to: '2026-12-31',
      rows: [
        {
          id: 'm1',
          type: 'sale',
          qtyDelta: -2,
          unitCost: 10000,
          batchNumber: 'B-1',
          referenceType: 'sale',
          referenceNumber: 'TRX-1',
          note: '=SUM(1,2)',
          userName: 'Budi',
          createdAt: '2026-12-27T07:30:00.000Z',
          balance: 8,
        },
        {
          id: 'm2',
          type: 'in',
          qtyDelta: 10,
          unitCost: 9000,
          batchNumber: 'B-1',
          referenceType: 'inbound',
          referenceNumber: 'INB-1',
          note: null,
          userName: null,
          createdAt: '2026-12-26T07:30:00.000Z',
          balance: 10,
        },
      ],
    });
    expect(doc.filename).toBe('kartu-stok-SKU-9');
    const csv = serializeCsv(doc);
    expect(csv).toContain('Waktu;Tipe;Referensi;Batch;Masuk;Keluar;Saldo;HPP;Catatan');
    expect(csv).toContain('Penjualan;TRX-1;B-1;;2;8;10000;"\'=SUM(1,2)"');
    expect(csv).toContain('Barang masuk;INB-1;B-1;10;;10;9000;');
  });
});
