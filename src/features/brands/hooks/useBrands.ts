'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';

export interface BrandRow {
  id: string;
  name: string;
  note: string | null;
}

export function useBrands(): {
  brands: BrandRow[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [brands, setBrands] = useState<BrandRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/brands');
      if (!res.ok) throw new Error('Gagal memuat merek');
      const json = (await res.json()) as { data?: BrandRow[] };
      setBrands(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat merek');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { brands, isLoading, error, refetch };
}
