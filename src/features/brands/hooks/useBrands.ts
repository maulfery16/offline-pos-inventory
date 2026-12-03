'use client';
import { useState, useEffect } from 'react';
import { Q } from '@nozbe/watermelondb';
import { useDatabase } from '@/core/db/hooks';
import Brand from '@/core/db/models/Brand';

export function useBrands(): { brands: Brand[]; isLoading: boolean } {
  const db = useDatabase();
  const [brands, setBrands] = useState<Brand[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) return;
    const subscription = db.collections
      .get<Brand>('brands')
      .query(Q.where('deleted_at', Q.eq(null)), Q.sortBy('name', Q.asc))
      .observe()
      .subscribe(result => {
        setBrands(result);
        setIsLoading(false);
      });
    return () => subscription.unsubscribe();
  }, [db]);

  return { brands, isLoading };
}
