'use client';
import { useState, useEffect } from 'react';
import { Q } from '@nozbe/watermelondb';
import { useDatabase } from '@/core/db/hooks';
import CustomerGroup from '@/core/db/models/CustomerGroup';

export function useCustomerGroups(): { groups: CustomerGroup[]; isLoading: boolean } {
  const db = useDatabase();
  const [groups, setGroups] = useState<CustomerGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) return;
    const subscription = db.collections
      .get<CustomerGroup>('customer_groups')
      .query(
        Q.where('deleted_at', Q.eq(null)),
        Q.sortBy('price_level', Q.asc),
        Q.sortBy('code', Q.asc)
      )
      .observe()
      .subscribe(result => {
        setGroups(result);
        setIsLoading(false);
      });
    return () => subscription.unsubscribe();
  }, [db]);

  return { groups, isLoading };
}
