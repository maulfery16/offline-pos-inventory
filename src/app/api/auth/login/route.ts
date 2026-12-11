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

/**
 * POST /api/auth/login
 * Email + password login for admin / owner roles.
 * Requires a valid device token in the Authorization header (same as pin-verify).
 * Body: { email: string; password: string }
 * Returns: { sessionToken, userName, role }
 */
export async function POST(request: NextRequest) {
  try {
    // Require device JWT — tenantId/branchId come from it, never from the body
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Missing or invalid Authorization header' },
        { status: 401 },
      );
    }

    const deviceToken = authHeader.slice(7);
    let devicePayload;
    try {
      devicePayload = await verifyJWT(deviceToken);
    } catch {
      return NextResponse.json(
        { error: 'Invalid or expired device token' },
        { status: 401 },
      );
    }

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
    const { email, password } = body as { email?: string; password?: string };

    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return NextResponse.json(
        { error: 'Missing required fields: email, password' },
        { status: 400 },
      );
    }

    const normalizedEmail = email.toLowerCase().trim();
    const limitKey = rateLimitKey(request, 'login', normalizedEmail);
    const limit = checkRateLimit(limitKey);
    if (!limit.ok) return rateLimitedResponse(limit.retryAfter);

    // Look up user by email within this tenant
    const user = await prisma.user.findFirst({
      where: {
        tenantId,
        email: normalizedEmail,
        isActive: true,
        deletedAt: null,
      },
    });

    if (!user || !user.passwordHash) {
      recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'Email atau kata sandi salah.' }, { status: 401 });
    }

    // Email login is password-only. A PIN must never open an admin session.
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'Email atau kata sandi salah.' }, { status: 401 });
    }
    clearRateLimit(limitKey);

    // Only allow non-kasir roles through this endpoint
    if (user.role === 'kasir') {
      return NextResponse.json(
        { error: 'Kasir harus masuk dengan PIN, bukan email.' },
        { status: 403 },
      );
    }

    const sessionToken = await signJWT(
      {
        tenantId,
        branchId,
        deviceId,
        role: user.role as UserRole,
        userId: user.id,
        userName: user.name,
      },
      '8h',
    );

    return NextResponse.json({
      sessionToken,
      userName: user.name,
      role: user.role,
    });
  } catch (error) {
    console.error('[POST /api/auth/login]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
