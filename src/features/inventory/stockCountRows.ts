/**
 * Loads every inventory-batch row matching stock-count filters so print/CSV
 * exports include rows beyond the visible paginated page.
 */
import { apiFetch } from '@/core/auth/client';
import type { InventoryBatchRow } from './hooks/useInventoryBatches';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface StockCountExportQuery {
  search?: string;
  categoryId?: string;
  rack?: string;
}

const EXPORT_PAGE_LIMIT = 100;

export async function fetchAllStockCountRows(
  query: StockCountExportQuery = {},
): Promise<InventoryBatchRow[]> {
  const rows: InventoryBatchRow[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(EXPORT_PAGE_LIMIT),
      includeEmpty: '1',
    });
    if (query.search?.trim()) params.set('search', query.search.trim());
    if (query.categoryId) params.set('categoryId', query.categoryId);
    if (query.rack) params.set('rack', query.rack);

    const res = await apiFetch(`/api/inventory/batches?${params.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat data stok untuk ekspor');
    const json = (await res.json()) as {
      data?: InventoryBatchRow[];
      pagination?: PaginationMeta;
    };
    rows.push(...(json.data ?? []));
    totalPages = json.pagination?.totalPages ?? 1;
    page += 1;
  } while (page <= totalPages);

  return rows;
}
