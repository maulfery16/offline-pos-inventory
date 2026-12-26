'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';
import type {
  InventoryConversion,
  InventoryProduct,
  InventoryUnit,
} from './useInventoryStock';

export function useInventoryProducts(): {
  products: InventoryProduct[];
  units: InventoryUnit[];
  unitConversions: InventoryConversion[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [unitConversions, setUnitConversions] = useState<InventoryConversion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/inventory/products');
      if (!res.ok) throw new Error('Gagal memuat data produk');
      const json = (await res.json()) as {
        products: InventoryProduct[];
        units: InventoryUnit[];
        unitConversions: InventoryConversion[];
      };
      setProducts(json.products ?? []);
      setUnits(json.units ?? []);
      setUnitConversions(json.unitConversions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data produk');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { products, units, unitConversions, isLoading, error, refetch };
}
