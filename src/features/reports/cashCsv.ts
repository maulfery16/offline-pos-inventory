/**
 * Builds CSV export rows for the cash report.
 */

import { escapeCsvCell } from '@/shared/utils/csv';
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

/**
 * Builds the cash report CSV from summary data and mutation rows.
 *
 * @param input - Date range, summary totals, and rows.
 * @returns CSV string.
 */
export function buildCashCsv(input: {
  from: string;
  to: string;
  summary: CashSummary;
  rows: CashCsvRow[];
}): string {
  const { from, to, summary, rows } = input;
  const line = (cells: Array<string | number | null>) => cells.map(escapeCsvCell).join(',');
  return [
    line(['Tanggal', `${from} s/d ${to}`]),
    line(['Kas awal', summary.openingCash]),
    line(['Penjualan tunai', summary.cashSales]),
    line(['Kas masuk', summary.cashIn]),
    line(['Kas keluar', summary.cashOut]),
    line(['Selisih shift', summary.variance]),
    '',
    line(['Tanggal', 'Tipe', 'Keterangan', 'Petugas', 'Cabang', 'Jumlah']),
    ...rows.map((row) =>
      line([
        formatWibDateTime(row.createdAt),
        TYPE_LABEL[row.type] ?? row.type,
        row.note ?? '',
        row.userName ?? '',
        row.branchName,
        row.amount,
      ]),
    ),
  ].join('\n');
}
