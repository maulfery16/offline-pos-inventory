/**
 * Builds export data for the cash report.
 */

import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';
import type { CashSummary } from './cashSummary';

export interface CashCsvRow {
  createdAt: string;
  type: string;
  amount: number;
  note: string | null;
  userName: string | null;
  branchName: string;
}

const TYPE_LABEL: Record<string, string> = {
  opening: 'Kas awal',
  in: 'Kas masuk',
  out: 'Kas keluar',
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

/** Builds the shared export document for the cash report. */
export function buildCashExport(input: {
  from: string;
  to: string;
  summary: CashSummary;
  rows: CashCsvRow[];
}): ExportDocument {
  const { from, to, summary, rows } = input;
  return {
    title: `Laporan kas ${from} s/d ${to}`,
    filename: `laporan-kas-${from}-${to}`,
    sections: [
      {
        rows: [
          ['Tanggal', `${from} s/d ${to}`],
          ['Kas awal', summary.openingCash],
          ['Penjualan tunai', summary.cashSales],
          ['Kas masuk', summary.cashIn],
          ['Kas keluar', summary.cashOut],
          ['Selisih shift', summary.variance],
        ],
      },
      {
        headers: ['Tanggal', 'Tipe', 'Keterangan', 'Petugas', 'Cabang', 'Jumlah'],
        rows: rows.map((row) => [
          formatWibDateTime(row.createdAt),
          TYPE_LABEL[row.type] ?? row.type,
          row.note ?? '',
          row.userName ?? '',
          row.branchName,
          row.amount,
        ]),
      },
    ],
  };
}

/** Semicolon-separated CSV for the cash report. */
export function buildCashCsv(input: {
  from: string;
  to: string;
  summary: CashSummary;
  rows: CashCsvRow[];
}): string {
  return serializeCsv(buildCashExport(input));
}
