export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateSession } from '@/core/auth/requireRole';
import { signJWT } from '@/core/auth';
import { setSessionCookie, SESSION_MAX_AGE_SECONDS } from '@/core/auth/session';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/auth/switch-branch — owner switches active branch without re-login.
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateSession(request, ['owner']);
    if (!auth.ok) return auth.response;
    const tenantId = auth.payload.tenantId;
    let body: { branchId?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const branchId = typeof body.branchId === 'string' ? body.branchId : '';
    if (!UUID_RE.test(branchId)) {
      return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
    }
    const [branch, tenant] = await Promise.all([
      prisma.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { id: true, name: true },
      }),
      prisma.tenant.findFirst({ where: { id: tenantId, deletedAt: null }, select: { name: true } }),
    ]);
    if (!branch) {
      return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 404 });
    }
    if (!tenant) {
      return NextResponse.json({ error: 'Tenant tidak ditemukan' }, { status: 404 });
    }

    const payload = auth.payload;
    const sessionToken = await signJWT(
      {
        tenantId,
        branchId: branch.id,
        deviceId: payload.deviceId,
        role: 'owner',
        userId: payload.userId,
        userName: payload.userName,
        sessionStartedAt: payload.sessionStartedAt ?? Date.now(),
      },
      '8h',
    );
    await writeAudit({
      tenantId,
      branchId: branch.id,
      userId: payload.userId,
      userName: payload.userName,
      role: payload.role,
      action: 'auth.switch_branch',
      metadata: { fromBranchId: payload.branchId, toBranchId: branch.id },
      request,
    });

    const response = NextResponse.json({
      userName: payload.userName,
      role: 'owner',
      userId: payload.userId,
      branchId: branch.id,
      branchName: branch.name,
      tenantName: tenant.name,
      tenantId,
      deviceId: payload.deviceId,
      expiresAt: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
    });
    return setSessionCookie(response, sessionToken);
  } catch (error) {
    logError('[POST /api/auth/switch-branch]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
