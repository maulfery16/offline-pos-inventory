/**
 * Builds CSV export rows for the selling-price history report.
 */

import { escapeCsvCell } from '@/shared/utils/csv';
import { roundMoney } from '@/shared/utils/currency';

export interface PriceHistoryCsvRow {
  changedAt: string;
  productSku: string;
  productName: string;
  branchName: string | null;
  oldPrice: number;
  newPrice: number;
  source: string;
  referenceLabel: string | null;
  changedBy: string | null;
}

const SOURCE_LABEL: Record<string, string> = {
  create: 'Awal',
  edit: 'Edit',
  inbound: 'Inbound',
};

function formatWibDateTime(iso: string): string {
  return new Date(iso).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Builds the selling-price history CSV for a date range.
 *
 * @param from - Start date.
 * @param to - End date.
 * @param rows - Price-history rows.
 * @returns CSV string.
 */
export function buildPriceHistoryCsv(
  from: string,
  to: string,
  rows: PriceHistoryCsvRow[],
): string {
  const line = (cells: Array<string | number | null>) => cells.map(escapeCsvCell).join(',');
  return [
    line(['Tanggal', `${from} s/d ${to}`]),
    '',
    line(['Tanggal', 'SKU', 'Produk', 'Cabang', 'Harga Lama', 'Harga Baru', 'Perubahan', 'Sumber', 'Oleh', 'Referensi']),
    ...rows.map((row) =>
      line([
        formatWibDateTime(row.changedAt),
        row.productSku,
        row.productName,
        row.branchName ?? 'Global',
        row.oldPrice,
        row.newPrice,
        roundMoney(row.newPrice - row.oldPrice),
        SOURCE_LABEL[row.source] ?? row.source,
        row.changedBy ?? '',
        row.referenceLabel ?? '',
      ]),
    ),
  ].join('\n');
}
