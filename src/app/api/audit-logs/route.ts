export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

// GET /api/audit-logs?limit=100&action=user.reset_pin
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    const { searchParams } = request.nextUrl;
    const rawLimit = parseInt(searchParams.get('limit') ?? '100', 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 100;
    const action = searchParams.get('action')?.trim();
    const scopeBranch =
      auth.payload.role === 'owner' ? searchParams.get('branchId') : branchId;
    if (
      auth.payload.role === 'owner' &&
      scopeBranch &&
      scopeBranch !== 'all' &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scopeBranch)
    ) {
      return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
    }

    const logs = await prisma.auditLog.findMany({
      where: {
        tenantId,
        ...(scopeBranch && scopeBranch !== 'all' ? { branchId: scopeBranch } : {}),
        ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        branchId: true,
        userId: true,
        userName: true,
        role: true,
        action: true,
        entityType: true,
        entityId: true,
        metadata: true,
        ip: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ data: logs });
  } catch (error) {
    logError('[GET /api/audit-logs]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
