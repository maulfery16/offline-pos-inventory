'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';

export interface InventoryProduct {
  id: string;
  sku: string;
  name: string;
  itemType: string;
  trackExpiry: boolean;
  categoryId: string | null;
  categoryName?: string | null;
  rack: string | null;
  reorderPoint: number;
  baseUnitId: string | null;
  baseBarcode: string | null;
  barcode: string | null;
  priceScheme: string;
  basePrice: number;
  defaultPrice: number;
  baseCost: number;
}

export interface InventoryBatch {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  batchNumber: string | null;
  expiryDate: string | null;
  receivedDate: string;
  currentQty: number;
  unitCost: number;
  isBlocked: boolean;
}

export interface InventoryUnit {
  id: string;
  code: string;
  name: string | null;
}

export interface InventoryConversion {
  id: string;
  productId: string;
  unitId: string;
  conversionFactor: number;
  barcode: string | null;
}

export interface InventoryStock {
  products: InventoryProduct[];
  batches: InventoryBatch[];
  units: InventoryUnit[];
  unitConversions: InventoryConversion[];
  summary: { lowStockCount: number; expiringCount: number };
}

export const INVENTORY_CHANGED_EVENT = 'inventory:changed';

/**
 * Dispatches the browser event that tells inventory hooks to refresh.
 */
export function notifyInventoryChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(INVENTORY_CHANGED_EVENT));
}

/**
 * Loads the current inventory stock snapshot and subscribes to inventory change events.
 *
 * @returns Stock snapshot, loading state, error, and refetch helper.
 */
export function useInventoryStock(): {
  stock: InventoryStock | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [stock, setStock] = useState<InventoryStock | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/inventory/stock');
      if (!res.ok) throw new Error('Gagal memuat data stok');
      setStock((await res.json()) as InventoryStock);
      notifyInventoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data stok');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { stock, isLoading, error, refetch };
}
