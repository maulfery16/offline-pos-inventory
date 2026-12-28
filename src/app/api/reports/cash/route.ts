export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { wibDate } from '@/features/reports/reportRange';
import { summarizeCashGroups } from '@/features/reports/cashSummary';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/reports/cash?from=&to=&branchId=&page=&limit=
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtBranchId = request.headers.get('x-branch-id');
    if (!tenantId || !jwtBranchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const range = parseProfitRange(searchParams.get('from'), searchParams.get('to'));
    if (!range) {
      return NextResponse.json(
        { error: 'Rentang tanggal tidak valid (YYYY-MM-DD atau ISO)' },
        { status: 400 },
      );
    }
    const { fromDate, toDate } = range;

    const requestedBranch = searchParams.get('branchId');
    let branchIdParam: string | null = jwtBranchId;
    if (requestedBranch === 'all') {
      branchIdParam = null;
    } else if (requestedBranch && requestedBranch !== jwtBranchId) {
      if (!UUID_RE.test(requestedBranch)) {
        return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
      }
      const branch = await prisma.branch.findFirst({
        where: { id: requestedBranch, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) {
        return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 404 });
      }
      branchIdParam = requestedBranch;
    }

    const { page, limit, skip } = parsePagination(searchParams, 10, 100);
    const branchFilter = branchIdParam ? { branchId: branchIdParam } : {};
    const rangeWhere = {
      tenantId,
      ...branchFilter,
      createdAt: { gte: fromDate, lte: toDate },
    };

    const [entryGroups, rows, total, txGroups, shiftAgg] = await Promise.all([
      prisma.cashDrawerEntry.groupBy({
        by: ['type'],
        where: rangeWhere,
        _sum: { amount: true },
      }),
      prisma.cashDrawerEntry.findMany({
        where: rangeWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          createdAt: true,
          type: true,
          amount: true,
          note: true,
          userName: true,
          branchId: true,
        },
      }),
      prisma.cashDrawerEntry.count({ where: rangeWhere }),
      prisma.transaction.groupBy({
        by: ['paymentMethod'],
        where: {
          tenantId,
          ...branchFilter,
          status: { not: 'void' },
          transactionDate: { gte: fromDate, lte: toDate },
        },
        _sum: { totalAmount: true },
        _count: { _all: true },
      }),
      prisma.shiftReport.aggregate({
        where: {
          tenantId,
          ...branchFilter,
          closedAt: { gte: fromDate, lte: toDate },
        },
        _sum: { expectedCash: true, physicalCash: true, variance: true },
        _count: { _all: true },
      }),
    ]);

    const branchIds = Array.from(new Set(rows.map((row) => row.branchId)));
    const branches = branchIds.length
      ? await prisma.branch.findMany({
          where: { id: { in: branchIds }, tenantId },
          select: { id: true, name: true },
        })
      : [];
    const branchNameById = new Map(branches.map((branch) => [branch.id, branch.name]));

    return NextResponse.json({
      from: wibDate(fromDate.getTime()),
      to: wibDate(toDate.getTime()),
      branchId: branchIdParam,
      summary: summarizeCashGroups(
        entryGroups.map((group) => ({ type: group.type, amount: group._sum.amount ?? 0 })),
        txGroups.map((group) => ({
          paymentMethod: group.paymentMethod,
          totalAmount: group._sum.totalAmount ?? 0,
          count: group._count._all,
        })),
        {
          expectedCash: shiftAgg._sum.expectedCash ?? 0,
          physicalCash: shiftAgg._sum.physicalCash ?? 0,
          variance: shiftAgg._sum.variance ?? 0,
          count: shiftAgg._count._all,
        },
      ),
      rows: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        type: row.type,
        amount: Number(row.amount),
        note: row.note,
        userName: row.userName,
        branchName: branchNameById.get(row.branchId) ?? row.branchId,
      })),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/reports/cash]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
