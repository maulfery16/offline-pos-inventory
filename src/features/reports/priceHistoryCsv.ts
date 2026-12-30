/**
 * Builds export data for the selling-price history report.
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';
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

/** Builds the shared export document for the price-history report. */
export function buildPriceHistoryExport(
  from: string,
  to: string,
  rows: PriceHistoryCsvRow[],
): ExportDocument {
  return {
    title: `Riwayat harga jual ${from} s/d ${to}`,
    filename: `history-harga-jual-${from}-${to}`,
    sections: [
      { rows: [['Tanggal', `${from} s/d ${to}`]] },
      {
        headers: ['Tanggal', 'SKU', 'Produk', 'Cabang', 'Harga Lama', 'Harga Baru', 'Perubahan', 'Sumber', 'Oleh', 'Referensi'],
        rows: rows.map((row) => [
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
      },
    ],
  };
}

/** Semicolon-separated CSV for the price-history report. */
export function buildPriceHistoryCsv(
  from: string,
  to: string,
  rows: PriceHistoryCsvRow[],
): string {
  return serializeCsv(buildPriceHistoryExport(from, to, rows));
}
