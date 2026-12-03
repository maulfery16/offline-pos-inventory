'use client';
import { useState, useEffect } from 'react';
import { Q } from '@nozbe/watermelondb';
import { useDatabase } from '@/core/db/hooks';
import Category from '@/core/db/models/Category';

export function useCategories(): { categories: Category[]; isLoading: boolean } {
  const db = useDatabase();
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) return;
    const subscription = db.collections
      .get<Category>('categories')
      .query(Q.where('deleted_at', Q.eq(null)), Q.sortBy('name', Q.asc))
      .observe()
      .subscribe(result => {
        setCategories(result);
        setIsLoading(false);
      });
    return () => subscription.unsubscribe();
  }, [db]);

  return { categories, isLoading };
}
