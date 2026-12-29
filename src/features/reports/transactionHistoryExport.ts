/**
 * Builds export data for the transaction history report.
 */
import { serializeCsv } from '@/shared/export/document';
import type { ExportDocument } from '@/shared/export/document';
import type { TransactionExportRow } from './transactionHistoryRows';

export interface TransactionHistoryExportInput {
  from: string;
  to: string;
  scopeLabel: string;
  rows: TransactionExportRow[];
}

const PAYMENT_LABEL: Record<string, string> = {
  tunai: 'Tunai',
  qris: 'QRIS',
  kartu: 'Kartu',
};

function dateLabel(from: string, to: string): string {
  if (from && to) return `${from} s/d ${to}`;
  if (from) return `Sejak ${from}`;
  if (to) return `Sampai ${to}`;
  return 'Semua tanggal';
}

function rangeSlug(from: string, to: string): string {
  if (from && to) return `${from}-${to}`;
  if (from) return `sejak-${from}`;
  if (to) return `sampai-${to}`;
  return 'semua';
}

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

export function buildTransactionHistoryExport(
  input: TransactionHistoryExportInput,
): ExportDocument {
  const { from, to, scopeLabel, rows } = input;
  return {
    title: `Riwayat transaksi ${dateLabel(from, to)}`,
    filename: `riwayat-transaksi-${rangeSlug(from, to)}`,
    sections: [
      {
        rows: [
          ['Tanggal', dateLabel(from, to)],
          ['Cabang', scopeLabel],
        ],
      },
      {
        headers: [
          'Struk', 'Tanggal', 'Kasir', 'Pelanggan', 'Metode Bayar', 'Referensi',
          'Baris', 'Qty', 'Total', 'Diskon', 'Pembulatan', 'Status', 'Alasan Void',
        ],
        rows: rows.map((row) => [
          row.receiptNumber,
          formatWibDateTime(row.transactionDate),
          row.cashierName,
          row.customerName,
          PAYMENT_LABEL[row.paymentMethod] ?? row.paymentMethod,
          row.paymentReference ?? '',
          row.itemCount,
          row.totalQty,
          row.totalAmount,
          row.discountAmount,
          row.roundingAmount,
          row.status === 'void' ? 'Void' : 'Posted',
          row.voidReason ?? '',
        ]),
      },
    ],
  };
}

export function buildTransactionHistoryCsv(input: TransactionHistoryExportInput): string {
  return serializeCsv(buildTransactionHistoryExport(input));
}
