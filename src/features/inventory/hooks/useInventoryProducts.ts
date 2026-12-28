'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/core/auth/client';
import type {
  InventoryConversion,
  InventoryProduct,
  InventoryUnit,
} from './useInventoryStock';

/**
 * Loads inventory product, unit, and unit-conversion reference data from the REST API.
 *
 * @returns Reference lists, loading state, error, and refetch helper.
 */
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
      let res: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await apiFetch('/api/inventory/products');
          if (res.ok || res.status < 500) break;
        } catch (err) {
          if (attempt === 1) throw err;
        }
        if (attempt === 0 && (!res || res.status >= 500)) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      if (!res || !res.ok) {
        const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
        throw new Error(
          body?.error ? `Gagal memuat data produk: ${body.error}` : 'Gagal memuat data produk',
        );
      }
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
