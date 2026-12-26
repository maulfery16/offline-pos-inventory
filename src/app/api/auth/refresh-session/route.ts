export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { signJWT } from '@/core/auth';
import { authenticateSession } from '@/core/auth/requireRole';
import { setSessionCookie, SESSION_MAX_AGE_SECONDS } from '@/core/auth/session';
import { logError } from '@/core/observability/logger';

// Accept a cookie expired within this window so a sleeping tab can renew itself.
const REFRESH_GRACE_SECONDS = 5 * 60;
// Sliding renewal never extends past this absolute session lifetime.
const MAX_SESSION_MS = 24 * 60 * 60 * 1000;

// POST /api/auth/refresh-session — sliding renewal for the current active session.
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateSession(request, undefined, {
      graceSeconds: REFRESH_GRACE_SECONDS,
    });
    if (!auth.ok) return auth.response;
    const payload = auth.payload;
    const now = Date.now();
    const sessionStartedAt =
      typeof payload.sessionStartedAt === 'number' ? payload.sessionStartedAt : now;
    if (now - sessionStartedAt >= MAX_SESSION_MS) {
      return NextResponse.json(
        { error: 'Sesi mencapai batas maksimal. Silakan masuk ulang.' },
        { status: 401 },
      );
    }

    const sessionToken = await signJWT(
      {
        tenantId: payload.tenantId,
        branchId: payload.branchId,
        deviceId: payload.deviceId,
        role: payload.role,
        ...(payload.userId ? { userId: payload.userId } : {}),
        ...(payload.userName ? { userName: payload.userName } : {}),
        sessionStartedAt,
      },
      '8h',
    );

    const response = NextResponse.json({
      userName: payload.userName,
      role: payload.role,
      userId: payload.userId,
      branchId: payload.branchId,
      tenantId: payload.tenantId,
      deviceId: payload.deviceId,
      expiresAt: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
    });
    return setSessionCookie(response, sessionToken);
  } catch (error) {
    logError('[POST /api/auth/refresh-session]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
