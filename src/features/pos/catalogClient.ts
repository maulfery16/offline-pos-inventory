import { apiFetch } from '@/core/auth/client';
import type { PosCatalog } from './types';

export interface PosCatalogQuery {
  search?: string;
  code?: string;
  ids?: string[];
  page?: number;
  limit?: number;
  quick?: boolean;
}

/** Fetches one POS catalog page or an exact lookup ({ code } / { ids }). */
export async function fetchPosCatalog(
  query: PosCatalogQuery = {},
  signal?: AbortSignal,
): Promise<PosCatalog> {
  const qs = new URLSearchParams();
  if (query.search?.trim()) qs.set('q', query.search.trim());
  if (query.code?.trim()) qs.set('code', query.code.trim());
  if (query.ids?.length) qs.set('ids', query.ids.join(','));
  if (query.page) qs.set('page', String(query.page));
  if (query.limit) qs.set('limit', String(query.limit));
  if (query.quick) qs.set('quick', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch(`/api/pos/catalog${suffix}`, { signal });
  if (!res.ok) throw new Error('Gagal memuat katalog produk');
  return (await res.json()) as PosCatalog;
}
