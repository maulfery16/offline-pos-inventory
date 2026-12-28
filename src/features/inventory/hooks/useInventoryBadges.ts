'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { INVENTORY_CHANGED_EVENT } from './useInventoryStock';

/**
 * Loads low-stock and expiring-soon badge counts for the sidebar.
 *
 * @returns Current badge counts.
 */
export function useInventoryBadges(): { lowStockCount: number; expiringCount: number } {
  const pathname = usePathname();
  const [counts, setCounts] = useState({ lowStockCount: 0, expiringCount: 0 });
  const toastedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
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
    };
    void load();
    const handleChanged = () => void load();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void load();
    };
    window.addEventListener(INVENTORY_CHANGED_EVENT, handleChanged);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener(INVENTORY_CHANGED_EVENT, handleChanged);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pathname]);

  return counts;
}
