/**
 * Client-side session/device token storage and authenticated fetch wrapper with automatic refresh.
 */

'use client'
const DEVICE_TOKEN_KEY = 'deviceToken'
const SESSION_TOKEN_KEY = 'sessionToken'
const SESSION_INFO_KEY = 'sessionInfo'
function isBrowser(): boolean {
  return typeof window !== 'undefined'
}
// Device JWT (30d) — issued on device registration
/**
 * Returns the stored device registration JWT, or null when unavailable.
 *
 * @returns Device JWT or null.
 */
export function getDeviceToken(): string | null {
  if (!isBrowser()) return null
  return localStorage.getItem(DEVICE_TOKEN_KEY)
}
/**
 * Stores the device registration JWT in localStorage.
 *
 * @param token - Device JWT.
 */
export function setDeviceToken(token: string): void {
  if (!isBrowser()) return
  localStorage.setItem(DEVICE_TOKEN_KEY, token)
}
// Legacy session token (pre-HttpOnly). New sessions are cookie-only; this
// remains only so an in-flight old session keeps working until re-login.
/**
 * Returns the legacy localStorage session JWT, or null when unavailable.
 *
 * @returns Session JWT or null.
 */
export function getSessionToken(): string | null {
  if (!isBrowser()) return null
  return localStorage.getItem(SESSION_TOKEN_KEY)
}
/**
 * Stores the legacy session JWT in localStorage.
 *
 * @param token - Session JWT.
 */
export function setSessionToken(token: string): void {
  if (!isBrowser()) return
  localStorage.setItem(SESSION_TOKEN_KEY, token)
}
export interface SessionInfo {
  role: string
  userId?: string
  userName?: string
  branchId?: string
  tenantId?: string
  deviceId?: string
  /** Epoch ms. UI-only guard; the server enforces the HttpOnly cookie. */
  expiresAt?: number
}
/**
 * Returns cached UI session metadata and clears it when expired.
 *
 * @returns Session metadata or null.
 */
export function getSessionInfo(): SessionInfo | null {
  if (!isBrowser()) return null
  try {
    const raw = localStorage.getItem(SESSION_INFO_KEY)
    if (!raw) return null
    const info = JSON.parse(raw) as SessionInfo
    if (typeof info.expiresAt === 'number' && info.expiresAt <= Date.now()) {
      localStorage.removeItem(SESSION_INFO_KEY)
      return null
    }
    return info
  } catch {
    return null
  }
}
/**
 * Stores UI session metadata in localStorage.
 *
 * @param info - Session metadata to persist.
 */
export function setSessionInfo(info: SessionInfo): void {
  if (!isBrowser()) return
  localStorage.setItem(SESSION_INFO_KEY, JSON.stringify(info))
}
/**
 * Removes the stored device registration JWT.
 */
export function clearDeviceToken(): void {
  if (!isBrowser()) return
  localStorage.removeItem(DEVICE_TOKEN_KEY)
}
/**
 * Removes the legacy session JWT and cached UI session metadata.
 */
export function clearSessionToken(): void {
  if (!isBrowser()) return
  localStorage.removeItem(SESSION_TOKEN_KEY)
  localStorage.removeItem(SESSION_INFO_KEY)
}
/**
 * Removes all stored device, session, and tenant data.
 */
export function clearAllTokens(): void {
  if (!isBrowser()) return
  localStorage.removeItem(DEVICE_TOKEN_KEY)
  localStorage.removeItem(SESSION_TOKEN_KEY)
  localStorage.removeItem(SESSION_INFO_KEY)
  clearTenantInfo()
}
export interface TenantInfo {
  tenantName: string
  branchName: string
  /** Branch where this device was registered; kept separate from the active session branch. */
  deviceBranchName?: string
}
/**
 * Returns cached tenant and branch display info, or null.
 *
 * @returns Tenant info or null.
 */
export function getTenantInfo(): TenantInfo | null {
  if (!isBrowser()) return null
  try {
    const raw = localStorage.getItem('tenantInfo')
    return raw ? JSON.parse(raw) as TenantInfo : null
  } catch { return null }
}
/**
 * Stores tenant and branch display info in localStorage.
 *
 * @param info - Tenant and branch labels.
 */
export function setTenantInfo(info: TenantInfo): void {
  if (!isBrowser()) return
  localStorage.setItem('tenantInfo', JSON.stringify(info))
}
/**
 * Removes cached tenant and branch display info.
 */
export function clearTenantInfo(): void {
  if (!isBrowser()) return
  localStorage.removeItem('tenantInfo')
}
/**
 * Returns true when a device registration JWT is present.
 *
 * @returns Whether the device is registered locally.
 */
export function isDeviceRegistered(): boolean {
  return !!getDeviceToken()
}
/**
 * Client-side pre-flight check: returns true only if the device JWT is present
 * and its `exp` claim is in the future. Does NOT verify the signature — that
 * happens server-side. Use this for UI decisions only (e.g. skipping a fetch
 * that would obviously 401).
 */
export function isDeviceTokenLikelyValid(): boolean {
  const token = getDeviceToken()
  if (!token) return false
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return false
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    ) as Record<string, unknown>
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now()
  } catch {
    return false
  }
}
/**
 * Rotates the stored device token when it expires within 7 days.
 * Safe to call on dashboard mount; failures are ignored and retried later.
 */
export async function refreshDeviceTokenIfNeeded(): Promise<void> {
  if (!isBrowser()) return
  const token = getDeviceToken()
  if (!token) return
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    ) as Record<string, unknown>
    const exp = typeof payload.exp === 'number' ? payload.exp * 1000 : 0
    const sevenDays = 7 * 24 * 60 * 60 * 1000
    if (exp && exp - Date.now() > sevenDays) return
    const res = await fetch('/api/auth/refresh-device', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return
    const data = (await res.json()) as { token?: string }
    if (data.token) setDeviceToken(data.token)
  } catch {
    // Non-fatal: the current token still works until expiry.
  }
}
let sessionRefreshInFlight: Promise<boolean> | null = null

/** Renew the current HttpOnly session cookie using the active session token. */
export async function refreshSession(): Promise<boolean> {
  if (!isBrowser()) return false
  if (sessionRefreshInFlight) return sessionRefreshInFlight
  sessionRefreshInFlight = (async () => {
    try {
      const headers: Record<string, string> = {}
      const legacy = getSessionToken()
      if (legacy) headers.Authorization = `Bearer ${legacy}`
      const res = await fetch('/api/auth/refresh-session', { method: 'POST', headers })
      if (!res.ok) return false
      const data = (await res.json().catch(() => null)) as Partial<SessionInfo> | null
      if (!data || typeof data.expiresAt !== 'number' || typeof data.role !== 'string') {
        return false
      }
      setSessionInfo({
        role: data.role,
        userId: data.userId,
        userName: data.userName,
        branchId: data.branchId,
        tenantId: data.tenantId,
        deviceId: data.deviceId,
        expiresAt: data.expiresAt,
      })
      return true
    } catch {
      return false
    }
  })().finally(() => {
    sessionRefreshInFlight = null
  })
  return sessionRefreshInFlight
}

/** Renew proactively when the session is within 30 minutes of expiry. */
export async function refreshSessionIfNeeded(thresholdMs = 30 * 60 * 1000): Promise<boolean> {
  if (!isBrowser()) return false
  const raw = localStorage.getItem(SESSION_INFO_KEY)
  let expiresAt: number | undefined
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as SessionInfo
      expiresAt = typeof parsed.expiresAt === 'number' ? parsed.expiresAt : undefined
    } catch {
      expiresAt = undefined
    }
  }
  const hasLegacy = Boolean(getSessionToken())
  if (!raw && !hasLegacy) return false
  if (typeof expiresAt === 'number' && expiresAt - Date.now() > thresholdMs) return false
  return refreshSession()
}

function isAuthApiRequest(input: RequestInfo | URL): boolean {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return new URL(raw, window.location.origin).pathname.startsWith('/api/auth/')
  } catch {
    return false
  }
}

// Authorization for auth/re-registration calls that need the device JWT.
/**
 * Builds Authorization headers from the stored device JWT.
 *
 * @returns Header map, or an empty object when no device token exists.
 */
export function getDeviceAuthHeaders(): Record<string, string> {
  const token = getDeviceToken()
  if (!token) return {}
  return { Authorization: `Bearer ${token}` }
}
// Backward-compatible helper: legacy session token, then device token.
/**
 * Builds Authorization headers using the legacy session token or device token.
 *
 * @returns Header map, or an empty object when no token exists.
 */
export function getAuthHeaders(): Record<string, string> {
  const token = getSessionToken() || getDeviceToken()
  if (!token) return {}
  return { Authorization: `Bearer ${token}` }
}
/**
 * Authenticated fetch wrapper for all dashboard API calls.
 * - Automatically injects the Authorization header from the stored token.
 * - On HTTP 401: tries one session refresh, retries the request, then redirects
 *   to /login only if the session cannot be renewed.
 * - The device token is preserved — the user only needs to re-login, not re-register.
 * - All other responses are returned as-is for the caller to handle.
 *
 * Usage: replace `fetch('/api/...', { headers: getAuthHeaders() })` with
 *        `apiFetch('/api/...')` everywhere in dashboard pages.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers)
  // New sessions live in an HttpOnly cookie and are sent automatically.
  // Keep sending a legacy localStorage session only during the transition.
  const legacySession = getSessionToken()
  if (legacySession) {
    headers.set('Authorization', `Bearer ${legacySession}`)
  }

  let response = await fetch(input, { ...init, headers })

  if (response.status === 401 && isBrowser() && !isAuthApiRequest(input)) {
    const refreshed = await refreshSession()
    if (refreshed) {
      response = await fetch(input, { ...init, headers })
    }
    if (response.status === 401) {
      clearSessionToken()
      // Preserve device token — user only needs to re-login, not re-register.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload clears in-memory session state
      window.location.href = '/login'
    }
  }

  return response
}
/**
 * Decodes the role claim from the session JWT without verifying the signature.
 * Signature verification happens server-side; this is purely for UI gating.
 * Returns null if no session token exists or the payload cannot be parsed.
 */
export function decodeSessionRole(): string | null {
  const info = getSessionInfo()
  if (info?.role) return info.role
  const token = getSessionToken()
  if (!token) return null
  try {
    const parts = token.split('.')
    if (parts.length < 2) return null
    // Base64url → Base64 → JSON
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    ) as Record<string, unknown>
    return typeof payload.role === 'string' ? payload.role : null
  } catch {
    return null
  }
}
/**
 * Client-side JWT payload decoder (no signature verification).
 * Only use for UI-layer decisions (e.g. role guards, display data).
 * Server routes MUST use verifyJWT() from core/auth/index.ts instead.
 */
export function decodeSessionToken<T = Record<string, unknown>>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    // Base64url → Base64 → JSON
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join(''),
    );
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}
