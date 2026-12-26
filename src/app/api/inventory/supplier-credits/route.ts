export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/inventory/supplier-credits?supplierId=...
// AP-facing credit notes produced by supplier returns.
export async function GET(request: NextRequest) {
  const auth = await authenticateRole(request, ['admin']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }

  const supplierId = request.nextUrl.searchParams.get('supplierId');
  if (supplierId && !UUID_RE.test(supplierId)) {
    return NextResponse.json({ error: 'Supplier tidak valid' }, { status: 400 });
  }

  try {
    const where = {
      tenantId,
      branchId,
      ...(supplierId ? { supplierId } : {}),
    };
    const { page, limit, skip } = parsePagination(request.nextUrl.searchParams);
    const [rows, total, posted] = await Promise.all([
      prisma.supplierCredit.findMany({
        where,
        orderBy: { creditDate: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          documentNumber: true,
          creditDate: true,
          supplierId: true,
          supplierName: true,
          totalCost: true,
          status: true,
          voidedAt: true,
          voidedBy: true,
          voidReason: true,
          stockOut: { select: { documentNumber: true } },
        },
      }),
      prisma.supplierCredit.count({ where }),
      prisma.supplierCredit.aggregate({
        where: { ...where, status: 'posted' },
        _sum: { totalCost: true },
        _count: { _all: true },
      }),
    ]);

    return NextResponse.json({
      summary: {
        postedTotal: Number(posted._sum.totalCost ?? 0),
        postedCount: posted._count._all,
      },
      rows: rows.map(({ stockOut, ...row }) => ({
        ...row,
        totalCost: Number(row.totalCost),
        stockOutNumber: stockOut.documentNumber,
      })),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/inventory/supplier-credits]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
