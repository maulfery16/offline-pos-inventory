/**
 * Builds export data for the inventory report.
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';

export interface InventoryReportCsvRow {
  productName: string;
  sku: string;
  openingQty: number;
  inQty: number;
  outQty: number;
  closingQty: number;
  inValue: number;
  outValue: number;
}

/** Builds the shared export document for the inventory report. */
export function buildInventoryReportExport(
  rows: InventoryReportCsvRow[],
  meta: { from: string; to: string },
): ExportDocument {
  const heading = `Laporan persediaan ${meta.from} s/d ${meta.to}`;
  return {
    title: heading,
    filename: `laporan-persediaan-${meta.from}-${meta.to}`,
    sections: [
      {
        heading,
        headers: [
          'Produk', 'SKU', 'Saldo awal', 'Masuk', 'Keluar', 'Saldo akhir',
          'Nilai masuk', 'Nilai keluar',
        ],
        rows: rows.map((row) => [
          row.productName,
          row.sku,
          row.openingQty,
          row.inQty,
          row.outQty,
          row.closingQty,
          row.inValue,
          row.outValue,
        ]),
      },
    ],
  };
}

/** Semicolon-separated CSV for the inventory report. */
export function buildInventoryReportCsv(
  rows: InventoryReportCsvRow[],
  meta: { from: string; to: string },
): string {
  return serializeCsv(buildInventoryReportExport(rows, meta));
}
