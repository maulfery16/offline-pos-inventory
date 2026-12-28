/**
 * Client hook that decodes the current auth payload for UI gating.
 */

'use client';

import { useMemo } from 'react';
import { getSessionToken, getDeviceToken, getSessionInfo, decodeSessionToken } from './client';
import type { JWTPayload } from './types';

/**
 * Returns the decoded JWT payload synchronously (no useEffect, no flicker).
 * Uses session token first, falls back to device token.
 * Returns null if no valid token is present.
 *
 * Client-side only — does NOT verify the JWT signature.
 * Server routes must use verifyJWT() from core/auth/index.ts instead.
 */
export function useAuthPayload(): JWTPayload | null {
  return useMemo(() => {
    const info = getSessionInfo();
    if (info) return info as JWTPayload;
    const raw = getSessionToken() ?? getDeviceToken();
    if (!raw) return null;
    return decodeSessionToken<JWTPayload>(raw);
  }, []);
}
