export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { dateFromInput } from '@/features/inventory/documents';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RECENT_LIMIT = 300;

// GET /api/inventory/movements?productId=...
// Returns the product card: opening balance from older rows, then the most
// recent movements with a running balance.
export async function GET(request: NextRequest) {
  const auth = await authenticateRole(request, ['admin']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  const productId = request.nextUrl.searchParams.get('productId');
  const fromParam = request.nextUrl.searchParams.get('from');
  const toParam = request.nextUrl.searchParams.get('to');

  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }
  if (!productId || !UUID_RE.test(productId)) {
    return NextResponse.json({ error: 'Produk tidak valid' }, { status: 400 });
  }
  if (
    (fromParam &&
      (!DATE_RE.test(fromParam) || Number.isNaN(Date.parse(fromParam)))) ||
    (toParam && (!DATE_RE.test(toParam) || Number.isNaN(Date.parse(toParam))))
  ) {
    return NextResponse.json({ error: 'Rentang tanggal tidak valid' }, { status: 400 });
  }

  try {
    const product = await prisma.product.findFirst({
      where: { id: productId, tenantId },
      select: { id: true, name: true, sku: true },
    });
    if (!product) {
      return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 });
    }

    const where = { tenantId, branchId, productId };
    const hasRange = Boolean(fromParam || toParam);
    const fromDate = fromParam ? dateFromInput(fromParam) : null;
    const toExclusive = toParam
      ? new Date(dateFromInput(toParam).getTime() + 24 * 60 * 60 * 1000)
      : null;

    if (hasRange) {
      const rangeWhere = {
        ...where,
        createdAt: {
          ...(fromDate ? { gte: fromDate } : {}),
          ...(toExclusive ? { lt: toExclusive } : {}),
        },
      };
      const [opening, movements] = await Promise.all([
        fromDate
          ? prisma.stockMovement.aggregate({
              where: { ...where, createdAt: { lt: fromDate } },
              _sum: { qtyDelta: true },
            })
          : Promise.resolve({ _sum: { qtyDelta: 0 } }),
        prisma.stockMovement.findMany({
          where: rangeWhere,
          orderBy: [{ createdAt: 'asc' }, { postedAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            type: true,
            qtyDelta: true,
            unitCost: true,
            batchNumber: true,
            referenceType: true,
            referenceNumber: true,
            note: true,
            userName: true,
            createdAt: true,
          },
        }),
      ]);

      let balance = opening._sum.qtyDelta ?? 0;
      const openingBalance = balance;
      const mapped = movements.map((movement) => {
        balance += movement.qtyDelta;
        return { ...movement, unitCost: Number(movement.unitCost), balance };
      });

      return NextResponse.json({
        product,
        openingBalance,
        hasMore: false,
        from: fromParam,
        to: toParam,
        movements: mapped,
      });
    }

    const [total, recent] = await Promise.all([
      prisma.stockMovement.aggregate({
        where,
        _sum: { qtyDelta: true },
        _count: { _all: true },
      }),
      prisma.stockMovement.findMany({
        where,
        orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
        take: RECENT_LIMIT,
        select: {
          id: true,
          type: true,
          qtyDelta: true,
          unitCost: true,
          batchNumber: true,
          referenceType: true,
          referenceNumber: true,
          note: true,
          userName: true,
          createdAt: true,
        },
      }),
    ]);

    const recentSum = recent.reduce((sum, movement) => sum + movement.qtyDelta, 0);
    const totalSum = total._sum.qtyDelta ?? 0;
    let balance = totalSum - recentSum;

    const movements = [...recent].reverse().map((movement) => {
      balance += movement.qtyDelta;
      return {
        ...movement,
        unitCost: Number(movement.unitCost),
        balance,
      };
    });

    return NextResponse.json({
      product,
      openingBalance: totalSum - recentSum,
      hasMore: total._count._all > recent.length,
      from: null,
      to: null,
      movements,
    });
  } catch (error) {
    logError('[GET /api/inventory/movements]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
