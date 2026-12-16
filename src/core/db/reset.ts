'use client';

import { clearOfflineCredentials } from '@/core/auth/offlineCache';

const LOCAL_KEYS = [
  'lastSyncAt',
  'pendingSyncCount',
  'syncBackfillVersion',
  'pos.heldTransactions',
];

/** Wipes local POS data when the device is ejected or re-registered to a new tenant. */
export async function resetLocalDeviceState(): Promise<void> {
  if (typeof window === 'undefined') return;
  for (const key of LOCAL_KEYS) localStorage.removeItem(key);
  clearOfflineCredentials();
  try {
    const mod = await import('./watermelon');
    const db = mod.watermelonDB;
    if (db) {
      await db.write(() => db.unsafeResetDatabase());
    }
  } catch (err) {
    console.error('[resetLocalDeviceState] Failed to reset local database:', err);
  }
}
