import { describe, expect, it } from 'vitest';
import { serializeCsv } from '@/shared/export/document';
import { buildExpiryExport } from '../expiryExport';

const baseRow = {
  id: 'b1',
  productId: 'p1',
  productName: 'Gula',
  sku: 'SKU-1',
  batchNumber: 'B-1',
  expiryDate: '2026-12-29',
  currentQty: 5,
  unitCost: 1000,
  isBlocked: false,
};

describe('buildExpiryExport', () => {
  it('exports expiry rows, status thresholds, and blocked batches', () => {
    const doc = buildExpiryExport({
      branchName: 'Cabang; A',
      range: '7',
      sort: 'fefo',
      today: '2026-12-29',
      rows: [
        { ...baseRow, id: 'b1', expiryDate: '2026-12-28' },
        { ...baseRow, id: 'b2', expiryDate: '2026-12-29', currentQty: 2 },
        { ...baseRow, id: 'b3', expiryDate: '2027-01-05' },
        { ...baseRow, id: 'b4', expiryDate: '2027-01-20' },
        { ...baseRow, id: 'b5', expiryDate: '2027-02-20' },
        {
          ...baseRow,
          id: 'b6',
          productName: '=SUM(1,2); Teh',
          batchNumber: 'B;1',
          expiryDate: '2026-12-28',
          isBlocked: true,
        },
        { ...baseRow, id: 'b7', expiryDate: 'bukan-tanggal' },
      ],
      blocked: [{ id: 'b6', productName: '=SUM(1,2); Teh', batchNumber: 'B;1', currentQty: 5 }],
    });

    expect(doc.filename).toBe('laporan-kedaluwarsa-7-2026-12-29');
    const csv = serializeCsv(doc);
    expect(csv).toContain('Cabang;"Cabang; A"');
    expect(csv).toContain('Rentang;≤7 hari');
    expect(csv).toContain('Urutan;FEFO (terdekat dulu)');
    expect(csv).toContain('Jumlah batch;7');
    expect(csv).toContain(
      'SKU;Produk;Batch;Kedaluwarsa;Sisa Hari;Stok;HPP Satuan;Nilai HPP;Status;Diblokir',
    );
    expect(csv).toContain('SKU-1;Gula;B-1;2026-12-28;-1;5;1000;5000;Kritis;Tidak');
    expect(csv).toContain('SKU-1;Gula;B-1;2026-12-29;0;2;1000;2000;Hari terakhir;Tidak');
    expect(csv).toContain('SKU-1;Gula;B-1;2027-01-05;7;5;1000;5000;Prioritas;Tidak');
    expect(csv).toContain('SKU-1;Gula;B-1;2027-01-20;22;5;1000;5000;Perhatian;Tidak');
    expect(csv).toContain('SKU-1;Gula;B-1;2027-02-20;53;5;1000;5000;Normal;Tidak');
    expect(csv).toContain(
      `SKU-1;"'=SUM(1,2); Teh";"B;1";2026-12-28;-1;5;1000;5000;Diblokir;Ya`,
    );
    expect(csv).toContain('SKU-1;Gula;B-1;bukan-tanggal;;5;1000;5000;Tidak diketahui;Tidak');
    expect(csv).toContain('Diblokir dari kasir');
    expect(csv).toContain('Produk;Batch;Stok');
    expect(csv).toContain(`"'=SUM(1,2); Teh";"B;1";5`);
  });

  it('omits the blocked section when there are no blocked batches', () => {
    const doc = buildExpiryExport({
      branchName: 'Cabang A',
      range: 'all',
      sort: 'latest',
      today: '2026-12-29',
      rows: [],
      blocked: [],
    });
    const csv = serializeCsv(doc);
    expect(csv).toContain('Rentang;Semua batch');
    expect(csv).toContain('Urutan;Kedaluwarsa terbaru');
    expect(csv).toContain('Jumlah batch;0');
    expect(csv).not.toContain('Diblokir dari kasir');
  });
});
