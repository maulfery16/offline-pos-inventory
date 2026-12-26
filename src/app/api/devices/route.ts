export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
// GET /api/devices?page=&limit=
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { page, limit, skip } = parsePagination(request.nextUrl.searchParams, 10, 200);
    const where = {
      tenantId,
      ...(auth.payload.role !== 'owner' && branchId ? { branchId } : {}),
    };
    const [total, devices] = await Promise.all([
      prisma.device.count({ where }),
      prisma.device.findMany({
        where,
        skip,
        take: limit,
        include: {
          branch: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return NextResponse.json({
      devices,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/devices]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
