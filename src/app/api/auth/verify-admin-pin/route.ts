export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import {
  checkRateLimit,
  clearRateLimit,
  rateLimitKey,
  rateLimitedResponse,
  recordRateLimitFailure,
} from '@/core/auth/rateLimit';

/**
 * Verifies an admin/owner PIN for an in-cart action (e.g. void item) without
 * minting a new session cookie. The caller keeps its cashier session.
 */
export async function POST(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    let body: { pin?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (!/^\d{4,6}$/.test(pin)) {
      return NextResponse.json({ error: 'PIN harus 4–6 digit angka' }, { status: 400 });
    }

    const limitKey = rateLimitKey(request, 'admin-pin', tenantId);
    const limit = checkRateLimit(limitKey);
    if (!limit.ok) return rateLimitedResponse(limit.retryAfter);

    const approvers = await prisma.user.findMany({
      where: {
        tenantId,
        role: { in: ['admin', 'owner'] },
        isActive: true,
        deletedAt: null,
      },
      select: { pinHash: true },
    });

    let valid = false;
    for (const approver of approvers) {
      if (approver.pinHash && (await bcrypt.compare(pin, approver.pinHash))) {
        valid = true;
        break;
      }
    }

    if (!valid) {
      recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'PIN admin salah' }, { status: 401 });
    }
    clearRateLimit(limitKey);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[POST /api/auth/verify-admin-pin]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
