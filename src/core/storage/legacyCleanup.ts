/**
 * One-release cleanup shim for legacy offline/sync storage artifacts.
 * Triggered by: app load and device eject/re-register.
 */

const LEGACY_OFFLINE_KEYS = [
  'offlineCredentials',
  'offlineBranches',
  'lastSyncAt',
  'pendingSyncCount',
  'syncBackfillVersion',
];

/**
 * One-release migration shim: clean up PWA/offline artifacts left on devices
 * that ran the previous offline-first build. Never removes active auth/session
 * or non-offline local preferences unless clearHeldCart is requested.
 */
export async function clearLegacyOfflineState(
  options: { clearHeldCart?: boolean } = {},
): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    for (const key of LEGACY_OFFLINE_KEYS) window.localStorage.removeItem(key);
    if (options.clearHeldCart) {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const key = window.localStorage.key(i);
        if (key === 'pos.heldTransactions' || key?.startsWith('pos.heldTransactions:')) {
          window.localStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Storage unavailable/private mode — nothing else to clean.
  }

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister().catch(() => false)));
    }
  } catch {
    // Best-effort service worker cleanup.
  }

  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
    }
  } catch {
    // Best-effort cache cleanup.
  }

  try {
    if (typeof indexedDB !== 'undefined') {
      await new Promise<void>((resolve) => {
        try {
          const request = indexedDB.deleteDatabase('offline-pos-db');
          request.onsuccess = () => resolve();
          request.onerror = () => resolve();
          request.onblocked = () => resolve();
        } catch {
          resolve();
        }
      });
    }
  } catch {
    // Best-effort IndexedDB cleanup.
  }
}
