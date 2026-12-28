/**
 * Builds CSV export rows for the sales-by-item report.
 */

import { escapeCsvCell } from '@/shared/utils/csv';
import { roundMoney } from '@/shared/utils/currency';

export interface SalesByItemCsvRow {
  sku: string;
  productName: string;
  qty: number;
  transactionCount: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  marginPct: number;
}

/**
 * Builds the sales-by-item report CSV from summary and item rows.
 *
 * @param from - Start date.
 * @param to - End date.
 * @param summary - Report totals.
 * @param rows - Per-item sales rows.
 * @returns CSV string.
 */
export function buildSalesByItemCsv(
  from: string,
  to: string,
  summary: {
    totalQty: number;
    totalRevenue: number;
    totalCogs: number;
    totalGrossProfit: number;
  },
  rows: SalesByItemCsvRow[],
): string {
  const line = (cells: Array<string | number | null>) => cells.map(escapeCsvCell).join(',');
  return [
    line(['Tanggal', `${from} s/d ${to}`]),
    line(['Total qty', summary.totalQty]),
    line(['Total penjualan', roundMoney(summary.totalRevenue)]),
    line(['Total HPP', roundMoney(summary.totalCogs)]),
    line(['Total laba kotor', roundMoney(summary.totalGrossProfit)]),
    '',
    line(['SKU', 'Produk', 'Qty', 'Transaksi', 'Penjualan', 'HPP', 'Laba Kotor', 'Margin (%)']),
    ...rows.map((row) =>
      line([
        row.sku,
        row.productName,
        row.qty,
        row.transactionCount,
        roundMoney(row.revenue),
        roundMoney(row.cogs),
        roundMoney(row.grossProfit),
        roundMoney(row.marginPct),
      ]),
    ),
  ].join('\n');
}
