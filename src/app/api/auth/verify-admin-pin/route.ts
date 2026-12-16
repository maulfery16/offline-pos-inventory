export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { writeAudit } from '@/core/audit/logAudit';
import { logError } from '@/core/observability/logger';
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
    const limit = await checkRateLimit(limitKey);
    if (!limit.ok) return rateLimitedResponse(limit.retryAfter);

    const approvers = await prisma.user.findMany({
      where: {
        tenantId,
        role: { in: ['admin', 'owner'] },
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, name: true, role: true, pinHash: true },
    });

    let approver: (typeof approvers)[number] | null = null;
    for (const candidate of approvers) {
      if (candidate.pinHash && (await bcrypt.compare(pin, candidate.pinHash))) {
        approver = candidate;
        break;
      }
    }

    if (!approver) {
      await recordRateLimitFailure(limitKey);
      return NextResponse.json({ error: 'PIN admin salah' }, { status: 401 });
    }
    await clearRateLimit(limitKey);
    await writeAudit({
      tenantId,
      branchId: request.headers.get('x-branch-id'),
      userId: approver.id,
      userName: approver.name,
      role: approver.role,
      action: 'auth.verify_admin_pin',
      request,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError('[POST /api/auth/verify-admin-pin]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
