'use client';
import {useCallback, useEffect, useState, startTransition } from 'react';
import { apiFetch } from '@/core/auth/client';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface CustomerGroupRow {
  id: string;
  code: string;
  name: string;
  discount: number;
  priceLevel: number;
}

interface CustomerGroupResponse {
  id: string;
  code: string;
  name: string;
  discount: number | string;
  priceLevel: number;
}

interface UseCustomerGroupsParams {
  page?: number;
  limit?: number;
}

/**
 * Loads paginated customer groups from the REST API and exposes loading, error, and refetch state.
 *
 * @param page - One-based page.
 * @param limit - Rows per page.
 * @returns Customer-group list state and refetch helper.
 */
export function useCustomerGroups({
  page = 1,
  limit = 200,
}: UseCustomerGroupsParams = {}): {
  groups: CustomerGroupRow[];
  pagination: PaginationMeta;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [groups, setGroups] = useState<CustomerGroupRow[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page,
    limit,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      const res = await apiFetch(`/api/customer-groups?${qs.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat grup pelanggan');
      const json = (await res.json()) as {
        data?: CustomerGroupResponse[];
        pagination?: PaginationMeta;
      };
      setGroups(
        (json.data ?? []).map((group) => ({
          id: group.id,
          code: group.code,
          name: group.name,
          discount: Number(group.discount),
          priceLevel: group.priceLevel,
        })),
      );
      if (json.pagination) setPagination(json.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat grup pelanggan');
    } finally {
      setIsLoading(false);
    }
  }, [page, limit]);

  useEffect(() => {
    startTransition(() => {
      void refetch();
    });
  }, [refetch]);

  return { groups, pagination, isLoading, error, refetch };
}
