/**
 * Loads every inventory-report row matching date/scope filters for CSV export.
 */
import { apiFetch } from '@/core/auth/client';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface InventoryReportRow {
  productId: string;
  productName: string;
  sku: string;
  openingQty: number;
  inQty: number;
  outQty: number;
  closingQty: number;
  inValue: number;
  outValue: number;
}

export async function fetchAllInventoryReportRows(params: {
  from: string;
  to: string;
  branchId: string | null;
}): Promise<InventoryReportRow[]> {
  const allRows: InventoryReportRow[] = [];
  let pageNo = 1;
  let totalPages = 1;

  do {
    const qs = new URLSearchParams({
      from: params.from,
      to: params.to,
      page: String(pageNo),
      limit: '100',
    });
    if (params.branchId === null) qs.set('branchId', 'all');
    else qs.set('branchId', params.branchId);

    const res = await apiFetch(`/api/reports/inventory?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat laporan persediaan untuk ekspor');
    const chunk = (await res.json()) as {
      rows?: InventoryReportRow[];
      pagination?: PaginationMeta;
    };
    allRows.push(...(chunk.rows ?? []));
    totalPages = chunk.pagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  return allRows;
}
