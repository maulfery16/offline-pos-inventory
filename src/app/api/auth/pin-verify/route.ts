export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import bcrypt from 'bcryptjs';
import { signJWT, verifyJWT } from '@/core/auth';
import type { UserRole } from '@/core/auth/types';
import {
  checkRateLimit,
  clearRateLimit,
  rateLimitKey,
  rateLimitedResponse,
  recordRateLimitFailure,
} from '@/core/auth/rateLimit';
import { setSessionCookie, SESSION_MAX_AGE_SECONDS } from '@/core/auth/session';
import { writeAudit } from '@/core/audit/logAudit';
import { logError } from '@/core/observability/logger';

// Fixed hash compared when the user is absent, so response timing stays
// constant whether or not the user id exists.
const DUMMY_BCRYPT_HASH = '$2a$10$5zxzkDq6rEHLD6hNet0f..5TYd.zynJl.X8QVSrROalFzbq4QKRem';


export async function POST(request: NextRequest) {
  try {
    // Extract and verify device JWT from Authorization header
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Missing or invalid Authorization header' }, { status: 401 });
    }

    const token = authHeader.slice(7);
    let devicePayload;
    try {
      devicePayload = await verifyJWT(token);
    } catch {
      return NextResponse.json({ error: 'Invalid or expired device token' }, { status: 401 });
    }

    // tenantId and branchId come ONLY from verified JWT, never from body
    const { tenantId, branchId, deviceId } = devicePayload;

    // A revoked device must not be able to mint a session.
    const activeDevice = await prisma.device.findFirst({
      where: { id: deviceId, tenantId, isRevoked: false },
      select: { id: true },
    });
    if (!activeDevice) {
      return NextResponse.json(
        { error: 'Device revoked or not registered' },
        { status: 401 },
      );
    }

    const body = await request.json();
    const { userId, pin } = body;

    if (typeof userId !== 'string' || typeof pin !== 'string' || !userId || !pin) {
      return NextResponse.json({ error: 'Missing required fields: userId, pin' }, { status: 400 });
    }
    if (!/^\d{4,6}$/.test(pin)) {
      return NextResponse.json({ error: 'PIN harus 4–6 digit angka' }, { status: 400 });
    }

    const limitKey = rateLimitKey(request, 'pin', userId);
    const limit = await checkRateLimit(limitKey);
    if (!limit.ok) return rateLimitedResponse(limit.retryAfter);

    // Find user — must belong to the JWT's tenant
    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        tenantId: tenantId, // CRITICAL: tenantId from JWT, not body
        isActive: true,
        deletedAt: null,
      },
    });

    if (!user) {
      await bcrypt.compare(pin, DUMMY_BCRYPT_HASH);
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'PIN salah' }, { status: 401 });
    }

    // Verify PIN
    const pinValid = await bcrypt.compare(pin, user.pinHash);
    if (!pinValid) {
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'PIN salah' }, { status: 401 });
    }
    await clearRateLimit(limitKey);
    if (user.role !== 'owner' && user.branchId !== branchId) {
      return NextResponse.json(
        { error: 'Akun ini tidak terdaftar untuk cabang perangkat ini.' },
        { status: 403 },
      );
    }

    // Sign 8-hour session token
    const sessionToken = await signJWT(
      {
        tenantId,
        branchId,
        deviceId,
        role: user.role as UserRole,
        userId: user.id,
        userName: user.name,
        sessionStartedAt: Date.now(),
      },
      '8h'
    );

    await writeAudit({
      tenantId,
      branchId,
      userId: user.id,
      userName: user.name,
      role: user.role,
      action: 'auth.pin_login',
      request,
    });

    const response = NextResponse.json({
      userName: user.name,
      role: user.role,
      userId: user.id,
      branchId,
      tenantId,
      deviceId,
      expiresAt: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
    });
    return setSessionCookie(response, sessionToken);
  } catch (error) {
    logError('[POST /api/auth/pin-verify]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
