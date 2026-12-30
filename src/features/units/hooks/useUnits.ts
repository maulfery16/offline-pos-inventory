'use client';
import {useCallback, useEffect, useState, startTransition } from 'react';
import { apiFetch } from '@/core/auth/client';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface UnitRow {
  id: string;
  code: string;
  name: string | null;
}

interface UseUnitsParams {
  page?: number;
  limit?: number;
  search?: string;
}

/**
 * Loads paginated unit master data from the REST API and exposes loading, error, and refetch state.
 *
 * @param page - One-based page.
 * @param limit - Rows per page.
 * @param search - Optional search query.
 * @returns Unit list state and refetch helper.
 */
export function useUnits({
  page = 1,
  limit = 200,
  search = '',
}: UseUnitsParams = {}): {
  units: UnitRow[];
  pagination: PaginationMeta;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [units, setUnits] = useState<UnitRow[]>([]);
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
      const res = await apiFetch(`/api/units?${qs.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat satuan');
      const json = (await res.json()) as {
        data?: UnitRow[];
        pagination?: PaginationMeta;
      };
      setUnits(json.data ?? []);
      if (json.pagination) setPagination(json.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat satuan');
    } finally {
      setIsLoading(false);
    }
  }, [page, limit, debouncedSearch]);

  useEffect(() => {
    startTransition(() => {
      void refetch();
    });
  }, [refetch]);

  return { units, pagination, isLoading, error, refetch };
}
