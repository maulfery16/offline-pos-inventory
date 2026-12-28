'use client';

/**
 * Shared layout for all /settings/* (owner-only) pages.
 * Legacy account settings paths redirect admin to their new /account/* pages.
 */
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { getSessionToken, getDeviceToken, getSessionInfo, decodeSessionToken } from '@/core/auth/client';
import type { JWTPayload } from '@/core/auth/types';

const LEGACY_ACCOUNT_PATHS = [
  '/account/users',
  '/account/users',
];

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const info = getSessionInfo();
    const raw = getSessionToken() ?? getDeviceToken();
    if (!info && !raw) { router.replace('/login'); return; }

    const payload = (info as JWTPayload | null) ?? decodeSessionToken<JWTPayload>(raw ?? '');
    if (!payload) { router.replace('/login'); return; }

    if (payload.role === 'kasir') { router.replace('/pos'); return; }
    if (payload.role !== 'owner') {
      const isLegacyAccountPath =
        pathname !== null && LEGACY_ACCOUNT_PATHS.includes(pathname);
      if (!isLegacyAccountPath || payload.role !== 'admin') {
        router.replace('/inventory');
        return;
      }
    }

    setReady(true);
  }, [router, pathname]);

  if (!ready) return null;

  return <>{children}</>;
}
