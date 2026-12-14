'use client';

import { useEffect, useState } from 'react';

/** Browser connectivity as React state; defaults to online during SSR. */
export function useOnlineStatus(): boolean {
  // Start optimistic so server and first client render match; the effect
  // immediately corrects it on an offline device.
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  return online;
}
