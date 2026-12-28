export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

// GET /api/audit-logs?page=&limit=&action=user.reset_pin&branchId=
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    const { searchParams } = request.nextUrl;
    const { page, limit, skip } = parsePagination(searchParams, 10, 200);
    const action = searchParams.get('action')?.trim();
    const requestedBranch = searchParams.get('branchId');
    const scopeBranch =
      auth.payload.role === 'owner' ? requestedBranch ?? branchId : branchId;
    if (
      auth.payload.role === 'owner' &&
      scopeBranch &&
      scopeBranch !== 'all' &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scopeBranch)
    ) {
      return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
    }
    const where = {
      tenantId,
      ...(scopeBranch && scopeBranch !== 'all' ? { branchId: scopeBranch } : {}),
      ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
    };

    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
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
      }),
    ]);

    return NextResponse.json({
      data: logs,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/audit-logs]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
