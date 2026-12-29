/**
 * Builds export data for the purchase report.
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';
import type { PurchaseSummaryResult } from './purchaseSummary';

/** Builds the shared export document for the purchase report. */
export function buildPurchaseExport(input: {
  from: string;
  to: string;
  summary: PurchaseSummaryResult['summary'];
  perItem: PurchaseSummaryResult['perItem'];
}): ExportDocument {
  const { from, to, summary, perItem } = input;
  return {
    title: `Laporan pembelian ${from} s/d ${to}`,
    filename: `laporan-pembelian-${from}-${to}`,
    sections: [
      {
        rows: [
          ['Tanggal', `${from} s/d ${to}`],
          ['Total pembelian', summary.totalCogs],
          ['Jumlah faktur', summary.invoiceCount],
          ['Total qty', summary.totalQty],
          ['Retur pembelian', summary.totalReturns],
        ],
      },
      {
        headers: ['SKU', 'Nama Item', 'Qty', 'Total HPP'],
        rows: perItem.map((item) => [item.sku, item.productName, item.qty, item.totalCogs]),
      },
    ],
  };
}

/** Semicolon-separated CSV for the purchase report. */
export function buildPurchaseCsv(input: {
  from: string;
  to: string;
  summary: PurchaseSummaryResult['summary'];
  perItem: PurchaseSummaryResult['perItem'];
}): string {
  return serializeCsv(buildPurchaseExport(input));
}
