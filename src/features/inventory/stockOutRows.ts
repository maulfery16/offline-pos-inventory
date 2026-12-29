/**
 * Loads every line item of a stock-out document for printing.
 */
import { apiFetch } from '@/core/auth/client';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface StockOutDetailItem {
  id: string;
  productName: string;
  sku: string;
  batchNumber: string | null;
  expiryDate: string | null;
  qty: number;
  unitCost: number;
  note: string | null;
}

export async function fetchAllStockOutItems(id: string): Promise<StockOutDetailItem[]> {
  const items: StockOutDetailItem[] = [];
  let pageNo = 1;
  let totalPages = 1;

  do {
    const qs = new URLSearchParams({
      page: String(pageNo),
      limit: '100',
    });
    const res = await apiFetch(`/api/inventory/stock-out/${id}?${qs.toString()}`);
    if (!res.ok) throw new Error('Gagal memuat detail barang keluar untuk dicetak');
    const chunk = (await res.json()) as {
      items?: StockOutDetailItem[];
      pagination?: PaginationMeta;
    };
    items.push(...(chunk.items ?? []));
    totalPages = chunk.pagination?.totalPages ?? 1;
    pageNo += 1;
  } while (pageNo <= totalPages);

  return items;
}
