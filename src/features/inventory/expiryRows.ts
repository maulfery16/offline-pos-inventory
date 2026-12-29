/**
 * Loads every expiry batch and blocked batch matching the active filters for export.
 */
import { apiFetch } from '@/core/auth/client';

export type ExpiryRange = '7' | '14' | '30' | 'all';
export type ExpirySort = 'fefo' | 'latest' | 'value';

export interface ExpiryExportRow {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  batchNumber: string | null;
  expiryDate: string;
  currentQty: number;
  unitCost: number;
  isBlocked: boolean;
}

export interface ExpiryBlockedRow {
  id: string;
  productName: string;
  batchNumber: string | null;
  currentQty: number;
}

export async function fetchAllExpiryExportData(params: {
  range: ExpiryRange;
  sort: ExpirySort;
}): Promise<{ rows: ExpiryExportRow[]; blocked: ExpiryBlockedRow[] }> {
  const rows: ExpiryExportRow[] = [];
  const blocked: ExpiryBlockedRow[] = [];
  let pageNo = 1;
  let totalPages = 1;
  let blockedTotalPages = 1;

  do {
    const qs = new URLSearchParams({
      page: String(pageNo),
      limit: '100',
      range: params.range,
      sort: params.sort,
      blockedPage: String(pageNo),
      blockedLimit: '100',
    });
    const res = await apiFetch(`/api/inventory/expiry?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat data kedaluwarsa untuk ekspor');
    const chunk = (await res.json()) as {
      data?: ExpiryExportRow[];
      pagination?: { totalPages?: number };
      blockedBatches?: ExpiryBlockedRow[];
      blockedPagination?: { totalPages?: number };
    };
    rows.push(...(chunk.data ?? []));
    blocked.push(...(chunk.blockedBatches ?? []));
    totalPages = chunk.pagination?.totalPages ?? 1;
    blockedTotalPages = chunk.blockedPagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  // Main pages can be fewer than blocked pages; fetch the remaining blocked pages.
  for (let blockedPage = totalPages + 1; blockedPage <= blockedTotalPages; blockedPage += 1) {
    const qs = new URLSearchParams({
      page: '1',
      limit: '1',
      range: params.range,
      sort: params.sort,
      blockedPage: String(blockedPage),
      blockedLimit: '100',
    });
    const res = await apiFetch(`/api/inventory/expiry?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat data kedaluwarsa untuk ekspor');
    const chunk = (await res.json()) as { blockedBatches?: ExpiryBlockedRow[] };
    blocked.push(...(chunk.blockedBatches ?? []));
  }

  return { rows, blocked };
}
