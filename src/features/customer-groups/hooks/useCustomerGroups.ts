'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';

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

export function useCustomerGroups(): {
  groups: CustomerGroupRow[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [groups, setGroups] = useState<CustomerGroupRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/customer-groups');
      if (!res.ok) throw new Error('Gagal memuat grup pelanggan');
      const json = (await res.json()) as { data?: CustomerGroupResponse[] };
      setGroups(
        (json.data ?? []).map((group) => ({
          id: group.id,
          code: group.code,
          name: group.name,
          discount: Number(group.discount),
          priceLevel: group.priceLevel,
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat grup pelanggan');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { groups, isLoading, error, refetch };
}
