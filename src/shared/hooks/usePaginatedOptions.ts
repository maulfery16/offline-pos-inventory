'use client';

import { useCallback, useEffect, useRef, useState, startTransition } from 'react';
import { apiFetch } from '@/core/auth/client';

interface PaginatedResponse<T> {
  data?: T[];
  pagination?: { totalPages?: number };
  totalPages?: number;
}

export interface UsePaginatedOptionsParams {
  endpoint: string;
  search?: string;
  searchParam?: 'search' | 'q';
  pageSizeParam?: 'limit' | 'pageSize';
  pageSize?: number;
  extraQuery?: string;
  enabled?: boolean;
  headers?: Record<string, string>;
}

/**
 * Shared remote options loader for searchable/paginated dropdowns.
 * Debounces search, aborts stale requests, and supports "load more".
 */
export function usePaginatedOptions<T>({
  endpoint,
  search = '',
  searchParam = 'search',
  pageSizeParam = 'limit',
  pageSize = 25,
  extraQuery = '',
  enabled = true,
  headers,
}: UsePaginatedOptionsParams) {
  const headersRef = useRef(headers);
  useEffect(() => {
    headersRef.current = headers;
  });
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [items, setItems] = useState<T[]>([]);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchPage = useCallback(
    async (pageToFetch: number, append: boolean) => {
      const requestId = ++requestIdRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      if (append) setIsLoadingMore(true);
      else setIsLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          page: String(pageToFetch),
          [pageSizeParam]: String(pageSize),
        });
        if (debouncedSearch.trim()) qs.set(searchParam, debouncedSearch.trim());
        if (extraQuery) {
          const extra = new URLSearchParams(extraQuery);
          extra.forEach((value, key) => qs.set(key, value));
        }
        const res = await apiFetch(`${endpoint}?${qs.toString()}`, {
          signal: controller.signal,
          ...(headersRef.current ? { headers: headersRef.current } : {}),
        });
        if (!res.ok) throw new Error('Gagal memuat opsi');
        const json = (await res.json()) as PaginatedResponse<T>;
        if (requestId !== requestIdRef.current) return;
        const rows = json.data ?? [];
        const totalPages = json.pagination?.totalPages ?? json.totalPages ?? 1;
        setItems((prev) => (append ? [...prev, ...rows] : rows));
        setPage(pageToFetch);
        setHasMore(pageToFetch < totalPages && rows.length > 0);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (requestId !== requestIdRef.current) return;
        setError('Gagal memuat opsi');
        if (!append) {
          setItems([]);
          setHasMore(false);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [endpoint, debouncedSearch, searchParam, pageSizeParam, pageSize, extraQuery],
  );

  useEffect(() => {
    if (!enabled) {
      abortRef.current?.abort();
      return;
    }
    startTransition(() => {
      void fetchPage(1, false);
    });
  }, [fetchPage, enabled]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const loadMore = useCallback(() => {
    if (!enabled || isLoading || isLoadingMore || !hasMore) return;
    void fetchPage(page + 1, true);
  }, [enabled, fetchPage, hasMore, isLoading, isLoadingMore, page]);

  return {
    items,
    isLoading,
    isLoadingMore,
    error,
    hasMore,
    loadMore,
  };
}
