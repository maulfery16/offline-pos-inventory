/**
 * Server-side authentication/role guards and throttled device last-seen updates.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyJWT } from './index';
import { prisma } from '@/core/db/prisma';
import { SESSION_COOKIE } from './session';
import type { JWTPayload, UserRole } from './types';

type AuthResult =
  | { ok: true; payload: JWTPayload }
  | { ok: false; response: NextResponse };

const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;
const lastSeenTouchedAt = new Map<string, number>();

function unauthorized(message = 'Unauthorized') {
  return NextResponse.json({ error: message }, { status: 401 });
}

/** Fire-and-forget activity timestamp, throttled per device to avoid a write per request. */
function touchDeviceLastSeen(deviceId: string, tenantId: string): void {
  const now = Date.now();
  const previous = lastSeenTouchedAt.get(deviceId);
  if (previous && now - previous < LAST_SEEN_THROTTLE_MS) return;
  lastSeenTouchedAt.set(deviceId, now);
  try {
    void Promise.resolve(
      prisma.device.updateMany({
        where: {
          id: deviceId,
          tenantId,
          isRevoked: false,
          OR: [
            { lastSeenAt: null },
            { lastSeenAt: { lt: new Date(now - LAST_SEEN_THROTTLE_MS) } },
          ],
        },
        data: { lastSeenAt: new Date(now) },
      }),
    ).catch(() => {});
  } catch {
    // Best-effort activity timestamp; never block an authenticated request.
  }
}

/**
 * Route-level auth backstop. Middleware verifies the JWT and injects the
 * tenant/branch/device headers, but a route must not trust those headers on
 * their own: a middleware bypass (or a spoofed header) would otherwise reach
 * the database as any tenant. Verify the token again and require its claims
 * to match the injected headers, then check the device is still active.
 */
export async function authenticateRequest(request: NextRequest): Promise<AuthResult> {
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const cookieToken = request.cookies.get(SESSION_COOKIE)?.value;

  let payload: JWTPayload | null = null;
  if (cookieToken) {
    try {
      payload = await verifyJWT(cookieToken);
    } catch {
      // Expired session cookie: try the device Bearer below.
    }
  }
  if (!payload && bearerToken) {
    try {
      payload = await verifyJWT(bearerToken);
    } catch {
      payload = null;
    }
  }
  if (!payload) {
    return { ok: false, response: unauthorized() };
  }

  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  const deviceId = request.headers.get('x-device-id');
  if (
    !tenantId ||
    !branchId ||
    !deviceId ||
    payload.tenantId !== tenantId ||
    payload.branchId !== branchId ||
    payload.deviceId !== deviceId
  ) {
    return { ok: false, response: unauthorized() };
  }

  const [device, activeUser] = await Promise.all([
    prisma.device.findFirst({
      where: { id: payload.deviceId, tenantId: payload.tenantId, isRevoked: false },
      select: { id: true },
    }),
    payload.userId
      ? prisma.user.findFirst({
          where: {
            id: payload.userId,
            tenantId: payload.tenantId,
            isActive: true,
            deletedAt: null,
          },
          select: { id: true },
        })
      : Promise.resolve(true),
  ]);
  if (!device || !activeUser) {
    // 401 (not 403) so the client clears the token and re-registers.
    return { ok: false, response: unauthorized('Device revoked, user inactive, or not registered') };
  }
  touchDeviceLastSeen(device.id, payload.tenantId);

  return { ok: true, payload };
}

/**
 * Auth for routes under /api/auth/* where the proxy does not inject tenant
 * headers. Verifies the cookie/Bearer token directly and checks the device.
 */
export async function authenticateSession(
  request: NextRequest,
  roles?: UserRole[],
  options?: { graceSeconds?: number },
): Promise<AuthResult> {
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const cookieToken = request.cookies.get(SESSION_COOKIE)?.value;
  const verifyOptions = options?.graceSeconds ? { clockTolerance: options.graceSeconds } : undefined;
  let payload: JWTPayload | null = null;
  if (cookieToken) {
    try { payload = await verifyJWT(cookieToken, verifyOptions); } catch { /* fallback */ }
  }
  if (!payload && bearerToken) {
    try { payload = await verifyJWT(bearerToken, verifyOptions); } catch { payload = null; }
  }
  if (!payload) {
    return { ok: false, response: unauthorized() };
  }
  const [device, activeUser] = await Promise.all([
    prisma.device.findFirst({
      where: { id: payload.deviceId, tenantId: payload.tenantId, isRevoked: false },
      select: { id: true },
    }),
    payload.userId
      ? prisma.user.findFirst({
          where: {
            id: payload.userId,
            tenantId: payload.tenantId,
            isActive: true,
            deletedAt: null,
          },
          select: { id: true },
        })
      : Promise.resolve(true),
  ]);
  if (!device || !activeUser) {
    return { ok: false, response: unauthorized('Device revoked, user inactive, or not registered') };
  }
  touchDeviceLastSeen(device.id, payload.tenantId);
  if (roles && roles.length > 0) {
    const role = payload.role;
    const allowed = roles.includes(role) || (role === 'owner' && roles.includes('admin'));
    if (!allowed) {
      return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
  }
  return { ok: true, payload };
}

/** Rejects the request unless its device is registered and not revoked. */
export async function requireActiveDevice(request: NextRequest): Promise<NextResponse | null> {
  const result = await authenticateRequest(request);
  return result.ok ? null : result.response;
}

/**
 * Role guard. The role comes from the verified JWT, never from the
 * client-supplied `x-user-role` header. `owner` is a superset of `admin`.
 * Returns the verified payload when the route also needs the acting user.
 */
export async function authenticateRole(
  request: NextRequest,
  roles: UserRole[],
): Promise<AuthResult> {
  const result = await authenticateRequest(request);
  if (!result.ok) return result;
  const role = result.payload.role;
  const allowed = roles.includes(role) || (role === 'owner' && roles.includes('admin'));
  if (!allowed) {
    return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return result;
}

/**
 * Requires the request to carry an authenticated role; returns a 401/403 response when denied.
 *
 * @param request - Incoming API request.
 * @param roles - Roles allowed to access the route; owner implicitly includes admin.
 * @returns Error response when denied, otherwise null.
 */
export async function requireRole(
  request: NextRequest,
  roles: UserRole[],
): Promise<NextResponse | null> {
  const result = await authenticateRole(request, roles);
  return result.ok ? null : result.response;
}
