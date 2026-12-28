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

// Fixed hash compared when the account is absent, so response timing stays
// constant whether or not the email exists.
const DUMMY_BCRYPT_HASH = '$2a$10$5zxzkDq6rEHLD6hNet0f..5TYd.zynJl.X8QVSrROalFzbq4QKRem';

/**
 * POST /api/auth/login
 * Email + password login for admin / owner roles.
 * Requires a valid device token in the Authorization header (same as pin-verify).
 * Body: { email: string; password: string }
 * Returns: { userName, role, userId, branchId, tenantId, deviceId, expiresAt }
 * and sets the session JWT as an HttpOnly cookie.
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
    const { email, password, branchId: requestedBranchId, role: requestedRole } = body as {
      email?: string;
      password?: string;
      branchId?: string;
      role?: string;
    };

    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return NextResponse.json(
        { error: 'Missing required fields: email, password' },
        { status: 400 },
      );
    }
    if (email.length > 255 || password.length > 200) {
      return NextResponse.json({ error: 'Email atau kata sandi terlalu panjang' }, { status: 400 });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const limitKey = rateLimitKey(request, 'login', normalizedEmail);
    const limit = await checkRateLimit(limitKey);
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
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'Email atau kata sandi salah.' }, { status: 401 });
    }

    // Email login is password-only. A PIN must never open an admin session.
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'Email atau kata sandi salah.' }, { status: 401 });
    }
    await clearRateLimit(limitKey);

    // Only allow non-cashier roles through this endpoint
    if (user.role === 'kasir') {
      return NextResponse.json(
        { error: 'Kasir harus masuk dengan PIN, bukan email.' },
        { status: 403 },
      );
    }
    if (requestedRole && requestedRole !== user.role) {
      return NextResponse.json(
        { error: 'Peran akun tidak sesuai. Pilih peran yang benar.' },
        { status: 403 },
      );
    }
    if (user.role !== 'owner' && user.branchId !== branchId) {
      return NextResponse.json(
        { error: 'Akun ini tidak terdaftar untuk cabang perangkat ini.' },
        { status: 403 },
      );
    }

    let sessionBranchId = branchId;
    if (requestedBranchId && requestedBranchId !== branchId) {
      if (user.role !== 'owner') {
        return NextResponse.json(
          { error: 'Hanya owner yang dapat memilih cabang lain.' },
          { status: 403 },
        );
      }
      const branch = await prisma.branch.findFirst({
        where: { id: requestedBranchId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) {
        return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 400 });
      }
      sessionBranchId = branch.id;
    }

    const [branchNameRow, deviceBranchNameRow, tenantRow] = await Promise.all([
      prisma.branch.findFirst({
        where: { id: sessionBranchId, tenantId, deletedAt: null },
        select: { name: true },
      }),
      prisma.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { name: true },
      }),
      prisma.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { name: true },
      }),
    ]);
    const sessionToken = await signJWT(
      {
        tenantId,
        branchId: sessionBranchId,
        deviceId,
        role: user.role as UserRole,
        userId: user.id,
        userName: user.name,
        sessionStartedAt: Date.now(),
      },
      '8h',
    );

    await writeAudit({
      tenantId,
      branchId: sessionBranchId,
      userId: user.id,
      userName: user.name,
      role: user.role,
      action: 'auth.login',
      metadata: { method: 'password' },
      request,
    });

    const response = NextResponse.json({
      userName: user.name,
      role: user.role,
      userId: user.id,
      branchId: sessionBranchId,
      branchName: branchNameRow?.name ?? null,
      deviceBranchName: deviceBranchNameRow?.name ?? null,
      tenantName: tenantRow?.name ?? null,
      tenantId,
      deviceId,
      expiresAt: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
    });
    return setSessionCookie(response, sessionToken);
  } catch (error) {
    logError('[POST /api/auth/login]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
