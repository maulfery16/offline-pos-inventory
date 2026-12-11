'use client';
import { useState, useEffect } from 'react';
import { Q } from '@nozbe/watermelondb';
import { useDatabase } from '@/core/db/hooks';
import Unit from '@/core/db/models/Unit';
import { dedupeUnitsByCode } from '../lib/dedupeUnits';

export function useUnits(): { units: Unit[]; isLoading: boolean } {
  const db = useDatabase();
  const [units, setUnits] = useState<Unit[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) return;
    const subscription = db.collections
      .get<Unit>('units')
      .query(Q.where('deleted_at', Q.eq(null)), Q.sortBy('code', Q.asc))
      .observe()
      .subscribe(result => {
        setUnits(dedupeUnitsByCode(result));
        setIsLoading(false);
      });
    return () => subscription.unsubscribe();
  }, [db]);

  return { units, isLoading };
}
