/**
 * Next.js Edge proxy that verifies JWTs and injects tenant/branch/device headers for API routes.
 * Triggered by: API requests matched by the proxy config.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyJWT } from '@/core/auth';
import type { JWTPayload } from '@/core/auth/types';
import { SESSION_COOKIE } from '@/core/auth/session';

// NOTE: Next 16 proxy convention (formerly middleware). It mutates request
// headers via NextResponse.next({ request: { headers } }). Device revocation
// (isRevoked) is enforced inside each API route handler via the injected
// x-device-id header; keep this file Prisma-free and Edge-compatible.

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Skip auth routes — let them through without JWT verification
  if (pathname.startsWith('/api/auth/')) {
    return NextResponse.next();
  }

  // Public health check for uptime monitors/load balancers
  if (pathname === '/api/health') {
    return NextResponse.next();
  }

  // Region endpoints serve global public reference data (no auth required — Requirement 3.6)
  if (pathname.startsWith('/api/regions/')) {
    return NextResponse.next();
  }

  // Verify the HttpOnly session cookie first; fall back to a Bearer token for
  // device registration and for clients from before the cookie rollout.
  const cookieToken = request.cookies.get(SESSION_COOKIE)?.value;
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  let payload: JWTPayload | null = null;
  if (cookieToken) {
    try {
      payload = await verifyJWT(cookieToken);
    } catch {
      // Expired cookie: allow the Bearer fallback below.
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
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    // Inject tenant/branch/device context into request headers for route handlers
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-tenant-id', payload.tenantId);
    requestHeaders.set('x-branch-id', payload.branchId);
    requestHeaders.set('x-device-id', payload.deviceId);
    requestHeaders.set('x-user-role', payload.role);

    return NextResponse.next({
      request: { headers: requestHeaders },
    });
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
}

export const config = {
  matcher: ['/api/:path*'],
};
