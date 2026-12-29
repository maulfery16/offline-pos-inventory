/**
 * Loads every stock-overview row matching the active filter/search for export.
 */
import { apiFetch } from '@/core/auth/client';

export type StockOverviewFilter = 'all' | 'low' | 'expiry';

export interface StockOverviewRow {
  id?: string;
  sku: string;
  name: string;
  categoryName: string | null;
  rack: string | null;
  available: number;
  reorderPoint: number;
  expiringDays: number;
}

export async function fetchAllStockOverviewRows(params: {
  filter: StockOverviewFilter;
  search: string;
}): Promise<StockOverviewRow[]> {
  const rows: StockOverviewRow[] = [];
  let pageNo = 1;
  let totalPages = 1;

  do {
    const qs = new URLSearchParams({
      page: String(pageNo),
      limit: '100',
      filter: params.filter,
    });
    const search = params.search.trim();
    if (search) qs.set('search', search);

    const res = await apiFetch(`/api/inventory/stock-list?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat data stok untuk ekspor');
    const chunk = (await res.json()) as {
      data?: StockOverviewRow[];
      pagination?: { totalPages?: number };
    };
    rows.push(...(chunk.data ?? []));
    totalPages = chunk.pagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  return rows;
}
