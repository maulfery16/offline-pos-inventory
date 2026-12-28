/**
 * Client hook that redirects unauthenticated or unauthorized users from protected pages.
 * Triggered by: mounting a protected page.
 */

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getSessionToken, getDeviceToken, getSessionInfo, decodeSessionToken } from './client';
import type { JWTPayload } from './types';

/**
 * Client-side route guard.
 *
 * Redirects to /login if:
 * - No device token exists (device not registered)
 * - No session token exists (user not logged in for this session)
 * - Session token cannot be decoded
 * - allowedRoles is provided and the user's role is not in the list
 *
 * Usage in a page component:
 *   useRequireAuth(['kasir'])          // cashier role only
 *   useRequireAuth(['admin', 'owner']) // admin or owner only
 *   useRequireAuth()                   // any authenticated session
 */
export function useRequireAuth(allowedRoles?: string[]) {
  const router = useRouter();

  useEffect(() => {
    const deviceToken = getDeviceToken();
    if (!deviceToken) {
      router.replace('/login');
      return;
    }

    const sessionInfo = getSessionInfo();
    const legacyToken = getSessionToken();
    const legacyPayload = legacyToken ? decodeSessionToken<JWTPayload>(legacyToken) : null;
    const payload = (sessionInfo as JWTPayload | null) ?? legacyPayload;
    if (!payload) {
      router.replace('/login');
      return;
    }

    if (allowedRoles && allowedRoles.length > 0) {
      const allowed =
        allowedRoles.includes(payload.role) ||
        (payload.role === 'owner' && allowedRoles.includes('admin'));
      if (!allowed) {
        // Redirect to correct dashboard based on actual role
        if (payload.role === 'kasir') router.replace('/pos');
        else if (payload.role === 'owner') router.replace('/reports/profit');
        else router.replace('/inventory');
      }
    }
  }, [router, allowedRoles]);
}
