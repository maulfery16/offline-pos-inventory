/**
 * Builds export data for the expiry dashboard.
 */
import type { ExportDocument } from '@/shared/export/document';
import { wibDay } from './expiryGuard';
import { expiryDateOnly, expiryDaysLeft, expiryStatus } from './expiryDisplay';
import type {
  ExpiryBlockedRow,
  ExpiryExportRow,
  ExpiryRange,
  ExpirySort,
} from './expiryRows';

export interface ExpiryExportInput {
  branchName: string;
  range: ExpiryRange;
  sort: ExpirySort;
  rows: ExpiryExportRow[];
  blocked: ExpiryBlockedRow[];
  today?: string;
}

const RANGE_LABEL: Record<ExpiryRange, string> = {
  '7': '≤7 hari',
  '14': '≤14 hari',
  '30': '≤30 hari',
  all: 'Semua batch',
};

const SORT_LABEL: Record<ExpirySort, string> = {
  fefo: 'FEFO (terdekat dulu)',
  latest: 'Kedaluwarsa terbaru',
  value: 'Nilai HPP terbesar',
};

export function buildExpiryExport(input: ExpiryExportInput): ExportDocument {
  const today = input.today ?? wibDay(new Date());
  const sections: ExportDocument['sections'] = [
    {
      rows: [
        ['Cabang', input.branchName],
        ['Rentang', RANGE_LABEL[input.range]],
        ['Urutan', SORT_LABEL[input.sort]],
        ['Jumlah batch', input.rows.length],
      ],
    },
    {
      headers: [
        'SKU', 'Produk', 'Batch', 'Kedaluwarsa', 'Sisa Hari',
        'Stok', 'HPP Satuan', 'Nilai HPP', 'Status', 'Diblokir',
      ],
      rows: input.rows.map((row) => {
        const expiry = expiryDateOnly(row.expiryDate) ?? row.expiryDate;
        const days = expiryDaysLeft(row.expiryDate, today);
        return [
          row.sku,
          row.productName,
          row.batchNumber ?? '',
          expiry,
          days ?? '',
          row.currentQty,
          row.unitCost,
          row.currentQty * row.unitCost,
          expiryStatus(row.isBlocked, days).label,
          row.isBlocked ? 'Ya' : 'Tidak',
        ];
      }),
    },
  ];

  if (input.blocked.length > 0) {
    sections.push({
      heading: 'Diblokir dari kasir',
      headers: ['Produk', 'Batch', 'Stok'],
      rows: input.blocked.map((row) => [row.productName, row.batchNumber ?? '', row.currentQty]),
    });
  }

  return {
    title: 'Laporan kedaluwarsa batch',
    filename: `laporan-kedaluwarsa-${input.range}-${today}`,
    sections,
  };
}
