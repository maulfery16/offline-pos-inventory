/**
 * Builds CSV export rows for the purchase report.
 */

import { escapeCsvCell } from '@/shared/utils/csv';
import type { PurchaseSummaryResult } from './purchaseSummary';

/**
 * Builds the purchase report CSV from summary and per-item totals.
 *
 * @param input - Date range, summary totals, and per-item rows.
 * @returns CSV string.
 */
export function buildPurchaseCsv(input: {
  from: string;
  to: string;
  summary: PurchaseSummaryResult['summary'];
  perItem: PurchaseSummaryResult['perItem'];
}): string {
  const { from, to, summary, perItem } = input;
  const line = (cells: Array<string | number | null>) => cells.map(escapeCsvCell).join(',');
  return [
    line(['Tanggal', `${from} s/d ${to}`]),
    line(['Total pembelian', summary.totalCogs]),
    line(['Jumlah faktur', summary.invoiceCount]),
    line(['Total qty', summary.totalQty]),
    line(['Retur pembelian', summary.totalReturns]),
    '',
    line(['SKU', 'Nama Item', 'Qty', 'Total HPP']),
    ...perItem.map((item) => line([item.sku, item.productName, item.qty, item.totalCogs])),
  ].join('\n');
}
