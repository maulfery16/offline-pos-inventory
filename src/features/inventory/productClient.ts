import { apiFetch } from '@/core/auth/client';
import type { InventoryConversion, InventoryProduct, InventoryUnit } from './types';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface InventoryProductQuery {
  search?: string;
  code?: string;
  ids?: string[];
  page?: number;
  limit?: number;
}

export interface InventoryProductListResponse {
  products: InventoryProduct[];
  units: InventoryUnit[];
  unitConversions: InventoryConversion[];
  pagination: PaginationMeta;
}

/** Row shape returned by the paginated /api/products picker endpoint. */
export interface InventoryProductOption {
  id: string;
  sku: string;
  name: string;
  itemType: string;
  trackExpiry?: boolean;
  categoryId?: string | null;
  rack?: string | null;
  reorderPoint?: number;
  baseUnitId?: string | null;
  baseBarcode?: string | null;
  barcode?: string | null;
  priceScheme?: string;
  basePrice?: number | string;
  defaultPrice?: number | string;
  baseCost?: number | string;
  unitRef?: { code?: string | null } | null;
}

/** Maps a product-picker row to the metadata cached by inventory screens. */
export function toInventoryProductFromOption(option: InventoryProductOption): InventoryProduct {
  return {
    id: option.id,
    sku: option.sku,
    name: option.name,
    itemType: option.itemType,
    trackExpiry: Boolean(option.trackExpiry),
    categoryId: option.categoryId ?? null,
    categoryName: null,
    rack: option.rack ?? null,
    reorderPoint: option.reorderPoint ?? 0,
    baseUnitId: option.baseUnitId ?? null,
    baseUnitCode: option.unitRef?.code ?? null,
    baseBarcode: option.baseBarcode ?? null,
    barcode: option.barcode ?? null,
    priceScheme: option.priceScheme ?? 'SINGLE',
    basePrice: Number(option.basePrice ?? 0),
    defaultPrice: Number(option.defaultPrice ?? 0),
    baseCost: Number(option.baseCost ?? 0),
  };
}

/** Fetches a paginated inventory product page or exact lookup ({ code } / { ids }). */
export async function fetchInventoryProducts(
  query: InventoryProductQuery = {},
  signal?: AbortSignal,
): Promise<InventoryProductListResponse> {
  const qs = new URLSearchParams();
  if (query.search?.trim()) qs.set('q', query.search.trim());
  if (query.code?.trim()) qs.set('code', query.code.trim());
  if (query.ids?.length) qs.set('ids', query.ids.join(','));
  if (query.page) qs.set('page', String(query.page));
  if (query.limit) qs.set('limit', String(query.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch(`/api/inventory/products${suffix}`, { signal });
  if (!res.ok) throw new Error('Gagal memuat data produk');
  return (await res.json()) as InventoryProductListResponse;
}

/** Resolves one scanned SKU/barcode/conversion barcode to a single product. */
export async function lookupInventoryProduct(code: string): Promise<InventoryProduct | null> {
  const json = await fetchInventoryProducts({ code });
  return json.products[0] ?? null;
}

/** Loads metadata for selected products that are not on the current list page. */
export async function fetchInventoryProductsByIds(ids: string[]): Promise<InventoryProduct[]> {
  if (ids.length === 0) return [];
  const json = await fetchInventoryProducts({ ids });
  return json.products;
}
