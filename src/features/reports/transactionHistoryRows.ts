/**
 * Loads every transaction row matching the current history filters for export.
 */
import { apiFetch } from '@/core/auth/client';

export interface TransactionExportRow {
  id: string;
  receiptNumber: string;
  transactionDate: string;
  totalAmount: number;
  discountAmount: number;
  roundingAmount: number;
  paymentMethod: string;
  paymentReference: string | null;
  status: string;
  voidReason: string | null;
  cashierName: string;
  customerName: string;
  itemCount: number;
  totalQty: number;
}

export async function fetchAllTransactionRows(params: {
  from: string;
  to: string;
  search: string;
  allBranches: boolean;
}): Promise<TransactionExportRow[]> {
  const rows: TransactionExportRow[] = [];
  let pageNo = 1;
  let totalPages = 1;

  do {
    const qs = new URLSearchParams({ page: String(pageNo), limit: '200' });
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.search.trim()) qs.set('search', params.search.trim());
    if (params.allBranches) qs.set('branchId', 'all');

    const res = await apiFetch(`/api/transactions?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal mengekspor riwayat transaksi. Coba lagi.');
    const chunk = (await res.json()) as {
      data?: TransactionExportRow[];
      pagination?: { totalPages?: number };
    };
    rows.push(...(chunk.data ?? []));
    totalPages = chunk.pagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  return rows;
}
