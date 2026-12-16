export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
// GET /api/reports/shift?limit=20
export async function GET(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin', 'owner']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');

    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const limit = Math.min(
      parseInt(request.nextUrl.searchParams.get('limit') ?? '20', 10),
      100
    );

    const shifts = await prisma.shiftReport.findMany({
      where: { tenantId, branchId },
      orderBy: { closedAt: 'desc' },
      take: limit,
      select: {
        id: true,
        closedAt: true,
        expectedCash: true,
        physicalCash: true,
        variance: true,
        status: true,
        note: true,
        openingCash: true,
        cashIn: true,
        cashOut: true,
        resolvedAt: true,
        resolvedBy: true,
        resolutionNote: true,
        transactionCount: true,
        totalRevenue: true,
      },
    });

    return NextResponse.json({
      data: shifts.map((s) => ({
        id: s.id,
        closedAt: s.closedAt.toISOString(),
        expectedCash: Number(s.expectedCash),
        physicalCash: Number(s.physicalCash),
        variance: Number(s.variance),
        openingCash: Number(s.openingCash),
        cashIn: Number(s.cashIn),
        cashOut: Number(s.cashOut),
        status: s.status,
        note: s.note,
        resolvedAt: s.resolvedAt?.toISOString() ?? null,
        resolvedBy: s.resolvedBy,
        resolutionNote: s.resolutionNote,
        transactionCount: s.transactionCount,
        totalRevenue: Number(s.totalRevenue),
      })),
    });
  } catch (error) {
    logError('[GET /api/reports/shift]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
