'use client';
import {useCallback, useEffect, useState, startTransition } from 'react';
import { apiFetch } from '@/core/auth/client';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface BrandRow {
  id: string;
  name: string;
  note: string | null;
}

interface UseBrandsParams {
  page?: number;
  limit?: number;
  search?: string;
}

/**
 * Loads paginated brand master data from the REST API and exposes loading, error, and refetch state.
 *
 * @param page - One-based page.
 * @param limit - Rows per page.
 * @param search - Optional search query.
 * @returns Brand list state and refetch helper.
 */
export function useBrands({
  page = 1,
  limit = 200,
  search = '',
}: UseBrandsParams = {}): {
  brands: BrandRow[];
  pagination: PaginationMeta;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [brands, setBrands] = useState<BrandRow[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page,
    limit,
    total: 0,
    totalPages: 1,
  });
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      const res = await apiFetch(`/api/brands?${qs.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat merek');
      const json = (await res.json()) as {
        data?: BrandRow[];
        pagination?: PaginationMeta;
      };
      setBrands(json.data ?? []);
      if (json.pagination) setPagination(json.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat merek');
    } finally {
      setIsLoading(false);
    }
  }, [page, limit, debouncedSearch]);

  useEffect(() => {
    startTransition(() => {
      void refetch();
    });
  }, [refetch]);

  return { brands, pagination, isLoading, error, refetch };
}
