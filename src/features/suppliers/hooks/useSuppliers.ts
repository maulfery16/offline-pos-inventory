'use client';
/** Feature: master-supplier */
import {useState, useEffect, useCallback, startTransition } from 'react';
import { apiFetch } from '@/core/auth/client';
import type { SupplierRow, SortField } from '../types';

interface UseSuppliersParams {
  q: string;
  page: number;
  pageSize: number;
  sort: SortField;
  order: 'asc' | 'desc';
}

interface UseSuppliersResult {
  data: SupplierRow[];
  total: number;
  totalPages: number;
  isLoading: boolean;
  isError: boolean;
  refresh: () => void;
}

/**
 * Loads paginated suppliers with search and sorting and exposes loading, error, and refetch state.
 *
 * @param q - Search query.
 * @param page - One-based page.
 * @param pageSize - Rows per page.
 * @param sort - Sort field.
 * @param order - Sort direction.
 * @returns Supplier list state and refetch helper.
 */
export function useSuppliers({
  q,
  page,
  pageSize,
  sort,
  order,
}: UseSuppliersParams): UseSuppliersResult {
  const [debouncedQ, setDebouncedQ] = useState(q);
  const [data, setData] = useState<SupplierRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isError, setIsError] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(timer);
  }, [q]);

  const fetchSuppliers = useCallback(async () => {
    setIsLoading(true);
    setIsError(false);
    try {
      const qs = new URLSearchParams({
        q: debouncedQ,
        page: String(page),
        pageSize: String(pageSize),
        sort,
        order,
      });
      const res = await apiFetch(`/api/suppliers?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        data: SupplierRow[];
        total: number;
        totalPages: number;
      };
      setData(json.data);
      setTotal(json.total);
      setTotalPages(json.totalPages);
    } catch {
      setIsError(true);
      setData([]);
      setTotal(0);
      setTotalPages(0);
    } finally {
      setIsLoading(false);
    }
  }, [debouncedQ, page, pageSize, sort, order]);

  useEffect(() => {
    startTransition(() => {
      void fetchSuppliers();
    });
  }, [fetchSuppliers, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  return { data, total, totalPages, isLoading, isError, refresh };
}
