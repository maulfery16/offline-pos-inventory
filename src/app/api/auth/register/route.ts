export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import bcrypt from 'bcryptjs';
import { signJWT } from '@/core/auth';
import { createSeedUnits } from '@/features/units/seed';
import { writeAudit } from '@/core/audit/logAudit';
import { logError } from '@/core/observability/logger';
import {
  checkRateLimit,
  clearRateLimit,
  rateLimitKey,
  rateLimitedResponse,
  recordRateLimitFailure,
} from '@/core/auth/rateLimit';

// Fixed hash compared when a lookup fails, so response timing stays constant
// across the "not found" and "wrong password" branches.
const DUMMY_BCRYPT_HASH = '$2a$10$5zxzkDq6rEHLD6hNet0f..5TYd.zynJl.X8QVSrROalFzbq4QKRem';
const INVALID_CREDENTIALS = 'Kredensial tidak valid';


export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { tenantCode, branchCode, deviceName, adminPassword } = body;

    if (
      typeof tenantCode !== 'string' ||
      typeof branchCode !== 'string' ||
      typeof deviceName !== 'string' ||
      typeof adminPassword !== 'string' ||
      !tenantCode ||
      !branchCode ||
      !deviceName ||
      !adminPassword
    ) {
      return NextResponse.json(
        { error: 'Missing required fields: tenantCode, branchCode, deviceName, adminPassword' },
        { status: 400 }
      );
    }
    if (tenantCode.length > 50 || branchCode.length > 50 || deviceName.length > 255) {
      return NextResponse.json(
        { error: 'Kode toko/cabang atau nama perangkat terlalu panjang' },
        { status: 400 }
      );
    }
    if (adminPassword.length > 72) {
      return NextResponse.json({ error: 'Kata sandi admin terlalu panjang' }, { status: 400 });
    }

    const limitKey = rateLimitKey(request, 'register', tenantCode);
    const limit = await checkRateLimit(limitKey);
    if (!limit.ok) return rateLimitedResponse(limit.retryAfter);

    // Find tenant by code
    const tenant = await prisma.tenant.findFirst({
      where: { code: tenantCode, deletedAt: null },
    });
    if (!tenant) {
      await bcrypt.compare(adminPassword, DUMMY_BCRYPT_HASH);
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }

    // Find branch by code within tenant
    const branch = await prisma.branch.findFirst({
      where: { tenantId: tenant.id, code: branchCode, deletedAt: null },
    });
    if (!branch) {
      await bcrypt.compare(adminPassword, DUMMY_BCRYPT_HASH);
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }

    // Verify admin password
    const tenantAdmin = await prisma.tenantAdmin.findUnique({
      where: { tenantId: tenant.id },
    });
    if (!tenantAdmin) {
      await bcrypt.compare(adminPassword, DUMMY_BCRYPT_HASH);
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }

    const passwordValid = await bcrypt.compare(adminPassword, tenantAdmin.passwordHash);
    if (!passwordValid) {
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }
    await clearRateLimit(limitKey);

    // Register device
    const device = await prisma.device.create({
      data: {
        tenantId: tenant.id,
        branchId: branch.id,
        name: deviceName,
        lastSeenAt: new Date(),
      },
    });

    // Seed default units for this tenant (idempotent — safe on repeat registrations)
    await createSeedUnits(tenant.id);

    // Sign long-lived device JWT (30 days)
    const token = await signJWT(
      {
        tenantId: tenant.id,
        branchId: branch.id,
        deviceId: device.id,
        role: 'device',
        deviceIssuedAt: Date.now(),
      },
      '30d'
    );

    await writeAudit({
      tenantId: tenant.id,
      branchId: branch.id,
      userName: deviceName,
      role: 'device',
      action: 'device.register',
      entityType: 'device',
      entityId: device.id,
      request,
    });

    return NextResponse.json({
      token,
      deviceId: device.id,
      tenantName: tenant.name,
      branchName: branch.name,
    });
  } catch (error) {
    logError('[POST /api/auth/register]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
