'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';

/** Registers the next-pwa service worker and notifies when an update is ready. */
export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;

    let notified = false;
    const notifyUpdate = () => {
      if (notified || !navigator.serviceWorker.controller) return;
      notified = true;
      toast('Versi baru aplikasi tersedia', {
        description: 'Muat ulang untuk memakai versi terbaru.',
        duration: 15000,
        action: { label: 'Muat ulang', onClick: () => window.location.reload() },
      });
    };

    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        if (registration.waiting) notifyUpdate();
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed') notifyUpdate();
          });
        });
      })
      .catch((err) => {
        console.error('[PwaRegister] service worker registration failed:', err);
      });
  }, []);

  return null;
}
