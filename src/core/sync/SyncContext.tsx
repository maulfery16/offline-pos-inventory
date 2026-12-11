'use client';

import { createContext, useContext } from 'react';

interface SyncContextValue {
  isSyncing: boolean;
  triggerSync: () => Promise<void>;
  lastSyncAt: Date | null;
  syncError: string | null;
  /** Transactions written locally but not yet pushed to the server. */
  pendingCount: number;
}

const noop = async () => {};

export const SyncContext = createContext<SyncContextValue>({
  isSyncing: false,
  triggerSync: noop,
  lastSyncAt: null,
  syncError: null,
  pendingCount: 0,
});

export function useSyncContext(): SyncContextValue {
  return useContext(SyncContext);
}
