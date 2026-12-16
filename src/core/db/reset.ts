'use client';

import { clearOfflineCredentials } from '@/core/auth/offlineCache';

const LOCAL_KEYS = [
  'lastSyncAt',
  'pendingSyncCount',
  'syncBackfillVersion',
  'pos.heldTransactions',
];

interface LokiLike {
  autosaveDisable?: () => void;
  throttledSavePending?: boolean;
  persistenceAdapter?: { operationInProgress?: boolean };
}

/**
 * LokiJS autosave runs every 500ms. Calling deleteDatabase while an IDB save
 * or load is in progress throws and leaves WatermelonDB's adapter broken.
 * Disable autosave and wait for the adapter to become idle first.
 */
async function waitForLokiIdle(db: { adapter: unknown }): Promise<void> {
  const adapter = db.adapter as {
    unsafeExecute?: (
      _operations: { loki: (_loki: LokiLike) => void },
      _callback: (_result: unknown) => void,
    ) => void;
  };
  if (typeof adapter.unsafeExecute !== 'function') return;

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    adapter.unsafeExecute!(
      {
        loki: (loki) => {
          try {
            loki.autosaveDisable?.();
          } catch {
            // ignore
          }
          const startedAt = Date.now();
          const check = () => {
            const busy =
              !!loki.persistenceAdapter?.operationInProgress || !!loki.throttledSavePending;
            if (!busy || Date.now() - startedAt > 3000) {
              finish();
              return;
            }
            setTimeout(check, 25);
          };
          check();
        },
      },
      (_result) => {},
    );
    setTimeout(finish, 3500);
  });
}

/** Wipes local POS data when the device is ejected or re-registered to a new tenant. */
export async function resetLocalDeviceState(): Promise<void> {
  if (typeof window === 'undefined') return;
  for (const key of LOCAL_KEYS) localStorage.removeItem(key);
  clearOfflineCredentials();
  try {
    const mod = await import('./watermelon');
    const db = mod.watermelonDB;
    if (!db) return;
    await waitForLokiIdle(db as unknown as { adapter: unknown });
    await db.write(async () => {
      await db.unsafeResetDatabase();
    });
  } catch (err) {
    console.error('[resetLocalDeviceState] Failed to reset local database:', err);
  }
}
