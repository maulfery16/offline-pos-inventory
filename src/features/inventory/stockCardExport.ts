/**
 * Builds export data for the stock-card report.
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';
import { formatDateTime } from '@/shared/utils';
import { MOVEMENT_TYPE_LABELS } from './movements';
import type { StockCardMovement } from './stockCardRows';

export interface StockCardExportInput {
  productName: string;
  sku: string;
  from: string;
  to: string;
  rows: StockCardMovement[];
}

function periodLabel(from: string, to: string): string {
  if (from && to) return `${from} s/d ${to}`;
  if (from) return `Sejak ${from}`;
  if (to) return `Sampai ${to}`;
  return 'Semua periode';
}

/** Builds the shared export document for one product's stock card. */
export function buildStockCardExport(input: StockCardExportInput): ExportDocument {
  const { productName, sku, from, to, rows } = input;
  return {
    title: `Kartu stok ${productName} (${sku})`,
    filename: `kartu-stok-${sku}`,
    sections: [
      {
        rows: [
          ['Produk', `${productName} (${sku})`],
          ['Periode', periodLabel(from, to)],
        ],
      },
      {
        headers: ['Waktu', 'Tipe', 'Referensi', 'Batch', 'Masuk', 'Keluar', 'Saldo', 'HPP', 'Catatan'],
        rows: rows.map((movement) => [
          formatDateTime(movement.createdAt),
          MOVEMENT_TYPE_LABELS[movement.type] ?? movement.type,
          movement.referenceNumber ?? '',
          movement.batchNumber ?? '',
          movement.qtyDelta > 0 ? movement.qtyDelta : '',
          movement.qtyDelta < 0 ? Math.abs(movement.qtyDelta) : '',
          movement.balance,
          movement.unitCost,
          movement.note ?? movement.userName ?? '',
        ]),
      },
    ],
  };
}

/** Semicolon-separated CSV for the stock-card report. */
export function buildStockCardCsv(input: StockCardExportInput): string {
  return serializeCsv(buildStockCardExport(input));
}
