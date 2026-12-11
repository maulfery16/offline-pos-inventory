'use client'

import { decodeJwt } from 'jose'
import { getDeviceToken } from '@/core/auth/client'
import type { JWTPayload } from '@/core/auth/types'

/**
 * branchId from the device JWT. The signature is verified server-side only;
 * this is for client-side filtering of the local WatermelonDB data.
 */
export function getDeviceBranchId(): string | null {
  const token = getDeviceToken()
  if (!token) return null
  try {
    const payload = decodeJwt(token) as JWTPayload
    return payload.branchId ?? null
  } catch {
    return null
  }
}
