'use client';

import { createContext, useContext } from 'react';

interface SyncContextValue {
  isSyncing: boolean;
  triggerSync: () => Promise<void>;
  lastSyncAt: Date | null;
  syncError: string | null;
}

const noop = async () => {};

export const SyncContext = createContext<SyncContextValue>({
  isSyncing: false,
  triggerSync: noop,
  lastSyncAt: null,
  syncError: null,
});

export function useSyncContext(): SyncContextValue {
  return useContext(SyncContext);
}
