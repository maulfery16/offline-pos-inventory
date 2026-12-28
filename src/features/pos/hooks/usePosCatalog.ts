'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';
import type { PosCatalog } from '../types';

/**
 * Loads the POS catalog snapshot from the REST API.
 *
 * @returns Catalog, loading state, error, and refetch helper.
 */
export function usePosCatalog(): {
  catalog: PosCatalog | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [catalog, setCatalog] = useState<PosCatalog | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pos/catalog');
      if (!res.ok) throw new Error('Gagal memuat katalog produk');
      const json = (await res.json()) as PosCatalog;
      setCatalog(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat katalog produk');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { catalog, isLoading, error, refetch };
}
