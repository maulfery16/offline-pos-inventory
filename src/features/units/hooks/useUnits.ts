'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';

export interface UnitRow {
  id: string;
  code: string;
  name: string | null;
}

export function useUnits(): {
  units: UnitRow[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/units');
      if (!res.ok) throw new Error('Gagal memuat satuan');
      const json = (await res.json()) as { data?: UnitRow[] };
      setUnits(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat satuan');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { units, isLoading, error, refetch };
}
