import { describe, expect, it } from 'vitest';
import { serializeCsv } from '@/shared/export/document';
import { buildStockOverviewExport } from '../stockOverviewExport';

const baseRow = {
  sku: 'SKU-1',
  categoryName: 'Sembako',
  rack: 'A1',
  available: 10,
  reorderPoint: 2,
  expiringDays: 999,
};

describe('buildStockOverviewExport', () => {
  it('exports meta and status labels with semicolon CSV escaping', () => {
    const doc = buildStockOverviewExport({
      filter: 'low',
      search: '=SUM(1,2); aqua',
      date: '2026-12-29',
      rows: [
        {
          ...baseRow,
          sku: 'SKU-1',
          name: '=SUM(1,2); Gula',
          categoryName: 'Sembako; Premium',
          available: 3,
          reorderPoint: 5,
          expiringDays: 120,
        },
        { ...baseRow, sku: 'SKU-2', name: 'Teh', expiringDays: -1 },
        { ...baseRow, sku: 'SKU-3', name: 'Kopi', expiringDays: 5 },
        { ...baseRow, sku: 'SKU-4', name: 'Air', expiringDays: 999 },
      ],
    });

    expect(doc.filename).toBe('stok-cabang-low-2026-12-29');
    const csv = serializeCsv(doc);
    expect(csv).toContain('Filter;Menipis');
    expect(csv).toContain('Jumlah SKU;4');
    expect(csv).toContain('SKU;Produk;Kategori;Rak;Tersedia;Reorder;Status;Sisa Hari Kedaluwarsa');
    expect(csv).toContain(
      `SKU-1;"'=SUM(1,2); Gula";"Sembako; Premium";A1;3;5;Menipis · di bawah reorder;120`,
    );
    expect(csv).toContain('SKU-2;Teh;Sembako;A1;10;2;Batch kedaluwarsa;-1');
    expect(csv).toContain('SKU-3;Kopi;Sembako;A1;10;2;Akan kedaluwarsa;5');
    expect(csv).toContain('SKU-4;Air;Sembako;A1;10;2;Aman;');
  });

  it('keeps meta and headers when there are no rows', () => {
    const doc = buildStockOverviewExport({
      filter: 'expiry',
      search: '',
      date: '2026-12-29',
      rows: [],
    });
    const csv = serializeCsv(doc);
    expect(doc.title).toBe('Daftar stok cabang');
    expect(csv).toContain('Filter;Akan kedaluwarsa');
    expect(csv).toContain('Jumlah SKU;0');
    expect(csv).toContain('SKU;Produk;Kategori;Rak;Tersedia;Reorder;Status;Sisa Hari Kedaluwarsa');
  });
});
