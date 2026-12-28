'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { INVENTORY_CHANGED_EVENT } from './useInventoryStock';

interface BadgeCounts {
  lowStockCount: number;
  expiringCount: number;
}

let inFlightSummary: Promise<BadgeCounts | null> | null = null;

function fetchBadgeCounts(): Promise<BadgeCounts | null> {
  if (!inFlightSummary) {
    inFlightSummary = apiFetch('/api/inventory/summary')
      .then((res) => {
        if (!res.ok) return null;
        return res.json() as Promise<{ lowStockCount?: number; expiringCount?: number }>;
      })
      .then((json) =>
        json
          ? {
              lowStockCount: Number(json.lowStockCount ?? 0),
              expiringCount: Number(json.expiringCount ?? 0),
            }
          : null,
      )
      .catch(() => null)
      .finally(() => {
        inFlightSummary = null;
      });
  }
  return inFlightSummary;
}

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
      const next = await fetchBadgeCounts();
      if (!next || cancelled) return;
      setCounts(next);
      if (!toastedRef.current && next.lowStockCount > 0) {
        toastedRef.current = true;
        toast.warning(`${next.lowStockCount} produk stok rendah — periksa halaman Inventaris`);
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
