'use client';
import {useCallback, useEffect, useState, startTransition } from 'react';
import { apiFetch } from '@/core/auth/client';
import type { RecentSale, RecentSalesResponse } from '../types';

/**
 * Loads recent sales and receipt history for the POS.
 *
 * @returns Recent sales, today count, loading state, error, and refetch helper.
 */
export function usePosTransactions(): {
  data: RecentSale[];
  todayCount: number;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [data, setData] = useState<RecentSale[]>([]);
  const [todayCount, setTodayCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/transactions/recent');
      if (!res.ok) throw new Error('Gagal memuat riwayat transaksi');
      const json = (await res.json()) as RecentSalesResponse;
      setData(json.data ?? []);
      setTodayCount(json.todayCount ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    startTransition(() => {
      void refetch();
    });
  }, [refetch]);

  return { data, todayCount, isLoading, error, refetch };
}
