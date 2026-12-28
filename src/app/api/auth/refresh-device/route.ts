export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { verifyJWT, signJWT } from '@/core/auth';
import { logError } from '@/core/observability/logger';

const DEVICE_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
// Sliding renewal never extends past this absolute device lifetime.
const MAX_DEVICE_MS = 90 * 24 * 60 * 60 * 1000;

// POST /api/auth/refresh-device — rotate a valid device token for another 30 days.
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Missing device token' }, { status: 401 });
    }
    const token = authHeader.slice(7);
    let payload;
    try {
      payload = await verifyJWT(token);
    } catch {
      return NextResponse.json({ error: 'Invalid or expired device token' }, { status: 401 });
    }
    if (payload.role !== 'device') {
      return NextResponse.json({ error: 'Device token required' }, { status: 401 });
    }

    const device = await prisma.device.findFirst({
      where: { id: payload.deviceId, tenantId: payload.tenantId, isRevoked: false },
      select: { id: true, tenantId: true, branchId: true, isRevoked: true },
    });
    if (!device) {
      return NextResponse.json({ error: 'Device revoked or not registered' }, { status: 401 });
    }

    await prisma.device.update({
      where: { id: device.id },
      data: { lastSeenAt: new Date() },
    });

    const now = Date.now();
    const issuedAt =
      typeof payload.deviceIssuedAt === 'number' ? payload.deviceIssuedAt : now;
    if (now - issuedAt >= MAX_DEVICE_MS) {
      return NextResponse.json(
        { error: 'Device token reached its maximum lifetime. Register the device again.' },
        { status: 401 },
      );
    }

    const nextToken = await signJWT(
      {
        tenantId: device.tenantId,
        branchId: device.branchId,
        deviceId: device.id,
        role: 'device',
        deviceIssuedAt: issuedAt,
      },
      '30d',
    );
    return NextResponse.json({
      token: nextToken,
      expiresAt: Date.now() + DEVICE_TOKEN_TTL_SECONDS * 1000,
    });
  } catch (error) {
    logError('[POST /api/auth/refresh-device]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
