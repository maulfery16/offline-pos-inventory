/**
 * Builds export data for the sales-by-item report.
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';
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

/** Builds the shared export document for the sales-by-item report. */
export function buildSalesByItemExport(
  from: string,
  to: string,
  summary: {
    totalQty: number;
    totalRevenue: number;
    totalCogs: number;
    totalGrossProfit: number;
  },
  rows: SalesByItemCsvRow[],
): ExportDocument {
  return {
    title: `Laporan penjualan per item ${from} s/d ${to}`,
    filename: `laporan-penjualan-item-${from}-${to}`,
    sections: [
      {
        rows: [
          ['Tanggal', `${from} s/d ${to}`],
          ['Total qty', summary.totalQty],
          ['Total penjualan', roundMoney(summary.totalRevenue)],
          ['Total HPP', roundMoney(summary.totalCogs)],
          ['Total laba kotor', roundMoney(summary.totalGrossProfit)],
        ],
      },
      {
        headers: ['SKU', 'Produk', 'Qty', 'Transaksi', 'Penjualan', 'HPP', 'Laba Kotor', 'Margin (%)'],
        rows: rows.map((row) => [
          row.sku,
          row.productName,
          row.qty,
          row.transactionCount,
          roundMoney(row.revenue),
          roundMoney(row.cogs),
          roundMoney(row.grossProfit),
          roundMoney(row.marginPct),
        ]),
      },
    ],
  };
}

/** Semicolon-separated CSV for the sales-by-item report. */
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
  return serializeCsv(buildSalesByItemExport(from, to, summary, rows));
}
