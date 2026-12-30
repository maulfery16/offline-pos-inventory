'use client';
import {useCallback, useEffect, useRef, useState, startTransition } from 'react';
import { apiFetch } from '@/core/auth/client';
import type { PaginationMeta } from '@/shared/utils/pagination';

export interface InventoryBatchRow {
  key: string;
  batchId: string | null;
  productId: string;
  productName: string;
  sku: string;
  unitId: string | null;
  unitCode: string | null;
  categoryId: string | null;
  categoryName?: string | null;
  rack: string | null;
  batchNumber: string | null;
  expiryDate: string | null;
  currentQty: number;
  isBlocked: boolean;
}

interface UseInventoryBatchesParams {
  page: number;
  limit: number;
  search?: string;
  includeEmpty?: boolean;
  positiveOnly?: boolean;
  categoryId?: string;
  rack?: string;
  batchId?: string;
  enabled?: boolean;
}

interface UseInventoryBatchesResult {
  rows: InventoryBatchRow[];
  racks: string[];
  pagination: PaginationMeta;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

const EMPTY_PAGINATION: PaginationMeta = {
  page: 1,
  limit: 10,
  total: 0,
  totalPages: 1,
};

/**
 * Loads paginated inventory batches with filter, search, and optional category/rack constraints.
 *
 * @param page - One-based page.
 * @param limit - Rows per page.
 * @param search - Optional search query.
 * @param includeEmpty - Include batches with zero quantity.
 * @param positiveOnly - Return only batches with positive quantity.
 * @param categoryId - Optional category filter.
 * @param rack - Optional rack filter.
 * @param batchId - Optional batch filter.
 * @param enabled - Whether fetching is enabled.
 * @returns Batch list state and refetch helper.
 */
export function useInventoryBatches({
  page,
  limit,
  search = '',
  includeEmpty = false,
  positiveOnly = false,
  categoryId = '',
  rack = '',
  batchId = '',
  enabled = true,
}: UseInventoryBatchesParams): UseInventoryBatchesResult {
  const [rows, setRows] = useState<InventoryBatchRow[]>([]);
  const [racks, setRacks] = useState<string[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    ...EMPTY_PAGINATION,
    page,
    limit,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const current = ++requestId.current;
    const controller = new AbortController();
    startTransition(() => {
      setIsLoading(true);
      setError(null);
    });

    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (search.trim()) params.set('search', search.trim());
    if (includeEmpty) params.set('includeEmpty', '1');
    if (positiveOnly) params.set('positiveOnly', '1');
    if (categoryId) params.set('categoryId', categoryId);
    if (rack) params.set('rack', rack);
    if (batchId) params.set('batchId', batchId);

    apiFetch(`/api/inventory/batches?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat data stok');
        return res.json() as Promise<{
          data: InventoryBatchRow[];
          pagination: PaginationMeta;
          racks?: string[];
        }>;
      })
      .then((json) => {
        if (current !== requestId.current) return;
        setRows(json.data ?? []);
        setPagination(json.pagination ?? { ...EMPTY_PAGINATION, page, limit });
        if (json.racks) setRacks(json.racks);
      })
      .catch((err) => {
        if (current !== requestId.current) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data stok');
        setRows([]);
        setPagination({ ...EMPTY_PAGINATION, page, limit });
      })
      .finally(() => {
        if (current === requestId.current) setIsLoading(false);
      });

    return () => controller.abort();
  }, [
    page,
    limit,
    search,
    includeEmpty,
    positiveOnly,
    categoryId,
    rack,
    batchId,
    enabled,
    tick,
  ]);

  const refetch = useCallback(() => setTick((value) => value + 1), []);

  return { rows, racks, pagination, isLoading, error, refetch };
}
