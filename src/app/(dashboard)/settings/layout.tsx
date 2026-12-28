'use client';

/** Shared layout for all /settings/* (owner-only) pages. */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSessionToken, getDeviceToken, getSessionInfo, decodeSessionToken } from '@/core/auth/client';
import type { JWTPayload } from '@/core/auth/types';

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const info = getSessionInfo();
    const raw = getSessionToken() ?? getDeviceToken();
    if (!info && !raw) { router.replace('/login'); return; }

    const payload = (info as JWTPayload | null) ?? decodeSessionToken<JWTPayload>(raw ?? '');
    if (!payload) { router.replace('/login'); return; }

    if (payload.role === 'kasir') { router.replace('/pos'); return; }
    if (payload.role !== 'owner') {
      router.replace('/inventory');
      return;
    }

    setReady(true);
  }, [router]);

  if (!ready) return null;

  return <>{children}</>;
}
