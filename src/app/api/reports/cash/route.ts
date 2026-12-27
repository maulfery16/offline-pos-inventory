export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { summarizeCashDrawer } from '@/features/reports/cashSummary';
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

    const [entries, rows, total, transactions, shifts] = await Promise.all([
      prisma.cashDrawerEntry.findMany({
        where: rangeWhere,
        select: { type: true, amount: true },
      }),
      prisma.cashDrawerEntry.findMany({
        where: rangeWhere,
        orderBy: { createdAt: 'desc' },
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
      prisma.transaction.findMany({
        where: {
          tenantId,
          ...branchFilter,
          status: { not: 'void' },
          transactionDate: { gte: fromDate, lte: toDate },
        },
        select: { paymentMethod: true, totalAmount: true },
      }),
      prisma.shiftReport.findMany({
        where: {
          tenantId,
          ...branchFilter,
          closedAt: { gte: fromDate, lte: toDate },
        },
        select: { expectedCash: true, physicalCash: true, variance: true },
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
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      branchId: branchIdParam,
      summary: summarizeCashDrawer(entries, transactions, shifts),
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
