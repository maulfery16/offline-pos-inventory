'use client';

/**
 * Shared layout for all /pengaturan/* sub-pages.
 * Handles auth guard (role check) so individual pages don't need to.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSessionToken, getDeviceToken, getSessionInfo, decodeSessionToken } from '@/core/auth/client';
import type { JWTPayload } from '@/core/auth/types';

export default function PengaturanLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const info = getSessionInfo();
    const raw = getSessionToken() ?? getDeviceToken();
    if (!info && !raw) { router.replace('/masuk'); return; }

    const payload = (info as JWTPayload | null) ?? decodeSessionToken<JWTPayload>(raw ?? '');
    if (!payload) { router.replace('/masuk'); return; }

    if (payload.role === 'kasir') { router.replace('/kasir'); return; }

    setReady(true);
  }, [router]);

  if (!ready) return null;

  return <>{children}</>;
}
