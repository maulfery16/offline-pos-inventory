export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/reports/shift?page=1&limit=10&branchId=all
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');

    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const requestedBranch = request.nextUrl.searchParams.get('branchId');
    let scopeBranch: string | null = branchId;
    if (requestedBranch === 'all') {
      if (auth.payload.role !== 'owner') {
        return NextResponse.json({ error: 'Hanya owner dapat melihat semua cabang' }, { status: 403 });
      }
      scopeBranch = null;
    } else if (requestedBranch && requestedBranch !== branchId) {
      if (auth.payload.role !== 'owner') {
        return NextResponse.json({ error: 'Tidak boleh melihat cabang lain' }, { status: 403 });
      }
      if (!UUID_RE.test(requestedBranch)) {
        return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
      }
      const branch = await prisma.branch.findFirst({
        where: { id: requestedBranch, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 404 });
      scopeBranch = requestedBranch;
    }

    const { page, limit, skip } = parsePagination(request.nextUrl.searchParams, 10, 100);
    const where = { tenantId, ...(scopeBranch ? { branchId: scopeBranch } : {}) };
    const [total, shifts] = await Promise.all([
      prisma.shiftReport.count({ where }),
      prisma.shiftReport.findMany({
        where,
        orderBy: { closedAt: 'desc' },
        skip,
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
      }),
    ]);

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
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/reports/shift]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
