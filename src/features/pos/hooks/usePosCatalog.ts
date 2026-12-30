'use client';
import { useCallback, useEffect, useRef, useState, startTransition } from 'react';
import { fetchPosCatalog } from '../catalogClient';
import type { PosCatalog } from '../types';

export interface UsePosCatalogParams {
  search?: string;
  page?: number;
  pageSize?: number;
  quick?: boolean;
}

/**
 * Loads the current POS product page from the REST API with server search/pagination.
 *
 * @returns Catalog page, loading state, error, and refetch helper.
 */
export function usePosCatalog({
  search = '',
  page = 1,
  pageSize = 25,
  quick = false,
}: UsePosCatalogParams = {}): {
  catalog: PosCatalog | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [catalog, setCatalog] = useState<PosCatalog | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const id = ++requestId.current;
      setIsLoading(true);
      setError(null);
      try {
        const json = await fetchPosCatalog({ search, page, limit: pageSize, quick }, signal);
        if (id !== requestId.current) return;
        setCatalog(json);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (id !== requestId.current) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat katalog produk');
      } finally {
        if (id === requestId.current) setIsLoading(false);
      }
    },
    [search, page, pageSize, quick],
  );

  useEffect(() => {
    const controller = new AbortController();
    startTransition(() => {
      void load(controller.signal);
    });
    return () => controller.abort();
  }, [load]);

  const refetch = useCallback(async () => {
    await load();
  }, [load]);

  return { catalog, isLoading, error, refetch };
}
