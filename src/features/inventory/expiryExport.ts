/**
 * Builds export data for the expiry dashboard.
 */
import type { ExportDocument } from '@/shared/export/document';
import { wibDay } from './expiryGuard';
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

function dateOnly(value: string): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function daysUntil(expiryDate: string, today: string): number | null {
  const expiry = dateOnly(expiryDate);
  if (!expiry) return null;
  const expiryMs = Date.parse(`${expiry}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(expiryMs) || !Number.isFinite(todayMs)) return null;
  return Math.round((expiryMs - todayMs) / 86400000);
}

function statusLabel(isBlocked: boolean, days: number | null): string {
  if (isBlocked) return 'Diblokir';
  if (days === null) return 'Tidak diketahui';
  if (days < 0) return 'Kritis';
  if (days === 0) return 'Hari terakhir';
  if (days <= 7) return 'Prioritas';
  if (days <= 30) return 'Perhatian';
  return 'Normal';
}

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
        const expiry = dateOnly(row.expiryDate) ?? row.expiryDate;
        const days = daysUntil(row.expiryDate, today);
        return [
          row.sku,
          row.productName,
          row.batchNumber ?? '',
          expiry,
          days ?? '',
          row.currentQty,
          row.unitCost,
          row.currentQty * row.unitCost,
          statusLabel(row.isBlocked, days),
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
