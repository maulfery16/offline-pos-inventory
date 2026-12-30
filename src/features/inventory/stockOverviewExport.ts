/**
 * Builds export data for the branch stock overview.
 */
import type { ExportDocument } from '@/shared/export/document';
import type { StockOverviewFilter, StockOverviewRow } from './stockOverviewRows';
import { wibDay } from './expiryGuard';

const FILTER_LABEL: Record<StockOverviewFilter, string> = {
  all: 'Semua',
  low: 'Menipis',
  expiry: 'Akan kedaluwarsa',
};

function statusLabel(row: StockOverviewRow): string {
  if (row.expiringDays < 0) return 'Batch kedaluwarsa';
  if (row.available <= row.reorderPoint) return 'Menipis · di bawah reorder';
  if (row.expiringDays <= 30) return 'Akan kedaluwarsa';
  return 'Aman';
}

export function buildStockOverviewExport(input: {
  filter: StockOverviewFilter;
  search: string;
  rows: StockOverviewRow[];
  date?: string;
}): ExportDocument {
  const date = input.date ?? wibDay(new Date());
  return {
    title: 'Daftar stok cabang',
    filename: `stok-cabang-${input.filter}-${date}`,
    sections: [
      {
        rows: [
          ['Filter', FILTER_LABEL[input.filter]],
          ['Pencarian', input.search.trim() || '—'],
          ['Jumlah SKU', input.rows.length],
        ],
      },
      {
        headers: [
          'SKU', 'Produk', 'Kategori', 'Rak', 'Tersedia', 'Reorder',
          'Status', 'Sisa Hari Kedaluwarsa',
        ],
        rows: input.rows.map((row) => [
          row.sku,
          row.name,
          row.categoryName ?? '',
          row.rack ?? '',
          row.available,
          row.reorderPoint,
          statusLabel(row),
          row.expiringDays >= 999 ? '' : row.expiringDays,
        ]),
      },
    ],
  };
}
