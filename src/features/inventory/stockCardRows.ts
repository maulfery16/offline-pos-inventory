/**
 * Loads every stock-card movement matching product/date filters for CSV export.
 */
import { apiFetch } from '@/core/auth/client';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface StockCardMovement {
  id: string;
  type: string;
  qtyDelta: number;
  unitCost: number;
  batchNumber: string | null;
  referenceType: string | null;
  referenceNumber: string | null;
  note: string | null;
  userName: string | null;
  createdAt: string;
  balance: number;
}

export async function fetchAllStockCardMovements(params: {
  productId: string;
  from: string;
  to: string;
}): Promise<StockCardMovement[]> {
  const pages: StockCardMovement[][] = [];
  let pageNo = 1;
  let totalPages = 1;

  do {
    const qs = new URLSearchParams({
      productId: params.productId,
      page: String(pageNo),
      limit: '100',
    });
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);

    const res = await apiFetch(`/api/inventory/movements?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat kartu stok untuk ekspor');
    const chunk = (await res.json()) as {
      movements?: StockCardMovement[];
      pagination?: PaginationMeta;
    };
    pages.push(chunk.movements ?? []);
    totalPages = chunk.pagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  // Un-ranged stock-card pages arrive newest-first; ranged pages arrive oldest-first.
  return (params.from || params.to ? pages : pages.reverse()).flat();
}
