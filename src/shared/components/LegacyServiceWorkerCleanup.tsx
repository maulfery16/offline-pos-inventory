'use client';

import { useEffect } from 'react';
import { clearLegacyOfflineState } from '@/core/storage/legacyCleanup';

/** One-release migration shim: removes old offline SW/cache/IndexedDB state. */
export default function LegacyServiceWorkerCleanup() {
  useEffect(() => {
    void clearLegacyOfflineState();
  }, []);
  return null;
}
