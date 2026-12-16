'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';

export interface CategoryRow {
  id: string;
  name: string;
  note: string | null;
}

export function useCategories(): {
  categories: CategoryRow[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/categories');
      if (!res.ok) throw new Error('Gagal memuat jenis');
      const json = (await res.json()) as { data?: CategoryRow[] };
      setCategories(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat jenis');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { categories, isLoading, error, refetch };
}
