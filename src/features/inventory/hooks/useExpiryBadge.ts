'use client'

import { useState, useEffect } from 'react'
import { Q } from '@nozbe/watermelondb'
import { useDatabase } from '@/core/db/hooks'
import { getDeviceBranchId } from './deviceBranch'

export const EXPIRY_WINDOW_DAYS = 30;

/**
 * Query clauses for "batches still in stock that are expired or expire within
 * the window". Split from the hook so the operators and the window can be
 * tested without a browser.
 */
export function expiryBadgeConditions(branchId: string, now: number) {
  return [
    Q.where('branch_id', branchId),
    Q.where('current_qty', Q.gt(0)),
    Q.where('expiry_date', Q.lte(now + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000)),
  ];
}

// ---------------------------------------------------------------------------
// useExpiryBadge
// Counts batches for this branch that still hold stock and are expired or
// expiring within 30 days. Subscribes to inventory_batches so the count
// updates after an offline sale or a sync pull.
// ---------------------------------------------------------------------------
export function useExpiryBadge(): { count: number } {
  const db = useDatabase()
  const [count, setCount] = useState(0)
  // The window means "30 days from now", so it has to advance on a device that
  // stays open for days — re-run the query hourly.
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60 * 60 * 1000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    if (!db) return
    const branchId = getDeviceBranchId()
    if (!branchId) return

    const subscription = db.collections
      .get('inventory_batches')
      .query(...expiryBadgeConditions(branchId, now))
      .observe()
      .subscribe((batches) => setCount(batches.length))

    return () => subscription.unsubscribe()
  }, [db, now])

  return { count }
}
