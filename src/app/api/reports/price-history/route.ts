export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { wibDate } from '@/features/reports/reportRange';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/reports/price-history?from=&to=&branchId=&q=&page=&limit=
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

    const q = (searchParams.get('q') ?? '').trim();
    const { page, limit, skip } = parsePagination(searchParams, 10, 100);
    const where = {
      tenantId,
      ...(branchIdParam ? { branchId: branchIdParam } : {}),
      changedAt: { gte: fromDate, lte: toDate },
      ...(q
        ? {
            product: {
              is: {
                OR: [
                  { name: { contains: q, mode: 'insensitive' as const } },
                  { sku: { contains: q, mode: 'insensitive' as const } },
                ],
              },
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.priceHistory.count({ where }),
      prisma.priceHistory.findMany({
        where,
        orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          changedAt: true,
          productId: true,
          oldPrice: true,
          newPrice: true,
          source: true,
          referenceLabel: true,
          changedBy: true,
          product: { select: { name: true, sku: true } },
          branch: { select: { name: true } },
        },
      }),
    ]);

    return NextResponse.json({
      from: wibDate(fromDate.getTime()),
      to: wibDate(toDate.getTime()),
      branchId: branchIdParam,
      data: rows.map((row) => ({
        id: row.id,
        changedAt: row.changedAt.toISOString(),
        productId: row.productId,
        productName: row.product?.name ?? '—',
        productSku: row.product?.sku ?? '',
        branchName: row.branch?.name ?? null,
        oldPrice: Number(row.oldPrice),
        newPrice: Number(row.newPrice),
        source: row.source,
        referenceLabel: row.referenceLabel,
        changedBy: row.changedBy,
      })),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/reports/price-history]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
