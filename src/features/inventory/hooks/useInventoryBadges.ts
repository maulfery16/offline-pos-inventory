'use client';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';

export function useInventoryBadges(): { lowStockCount: number; expiringCount: number } {
  const [counts, setCounts] = useState({ lowStockCount: 0, expiringCount: 0 });
  const toastedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch('/api/inventory/summary');
        if (!res.ok) return;
        const json = (await res.json()) as { lowStockCount?: number; expiringCount?: number };
        if (cancelled) return;
        const lowStockCount = Number(json.lowStockCount ?? 0);
        const expiringCount = Number(json.expiringCount ?? 0);
        setCounts({ lowStockCount, expiringCount });
        if (!toastedRef.current && lowStockCount > 0) {
          toastedRef.current = true;
          toast.warning(`${lowStockCount} produk stok rendah — periksa halaman Inventaris`);
        }
      } catch {
        // Badge counts are non-critical; keep previous values.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return counts;
}
