/**
 * Builds export data for the gross-profit report.
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';

export interface ProfitExportItem {
  productId?: string;
  productName: string;
  sku: string;
  quantity: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
}

export interface ProfitExportInput {
  from: string;
  to: string;
  totalRevenue: number;
  totalRounding?: number;
  totalCOGS: number;
  grossProfit: number;
  grossMarginPct: string;
  transactionCount: number;
  items: ProfitExportItem[];
}

/** Returns true only when the loaded profit summary matches the active filters. */
export function isProfitExportCurrent(input: {
  loadedKey: string | null;
  currentKey: string;
  isLoading: boolean;
  isError: boolean;
  hasData: boolean;
}): boolean {
  return (
    input.hasData &&
    !input.isLoading &&
    !input.isError &&
    input.loadedKey === input.currentKey
  );
}

/** Builds the shared export document for the profit report. */
export function buildProfitExport(input: ProfitExportInput): ExportDocument {
  const margin = Number(input.grossMarginPct);
  return {
    title: `Laporan laba kotor ${input.from} s/d ${input.to}`,
    filename: `laporan-laba-${input.from}-${input.to}`,
    sections: [
      {
        rows: [
          ['Tanggal', `${input.from} s/d ${input.to}`],
          ['Total Penjualan', input.totalRevenue],
          ['Pembulatan', input.totalRounding ?? 0],
          ['HPP', input.totalCOGS],
          ['Laba Kotor', input.grossProfit],
          ['Margin %', Number.isFinite(margin) ? margin : input.grossMarginPct],
          ['Jumlah Transaksi', input.transactionCount],
        ],
      },
      {
        headers: ['SKU', 'Nama Produk', 'Qty', 'Penjualan', 'HPP', 'Laba Kotor'],
        rows: input.items.map((item) => [
          item.sku,
          item.productName,
          item.quantity,
          item.revenue,
          item.cogs,
          item.grossProfit,
        ]),
      },
    ],
  };
}

/** Semicolon-separated CSV for the profit report. */
export function buildProfitCsv(input: ProfitExportInput): string {
  return serializeCsv(buildProfitExport(input));
}
