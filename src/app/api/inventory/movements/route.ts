export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { dateFromInput } from '@/features/inventory/documents';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/inventory/movements?productId=...&page=...&limit=...
// Returns the product card: opening balance before the current page, then
// paginated movements with a running balance.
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

    const { page, limit, skip } = parsePagination(request.nextUrl.searchParams);
    const where = { tenantId, branchId, productId };
    const hasRange = Boolean(fromParam || toParam);
    const fromDate = fromParam ? dateFromInput(fromParam) : null;
    const toExclusive = toParam
      ? new Date(dateFromInput(toParam).getTime() + 24 * 60 * 60 * 1000)
      : null;
    const movementSelect = {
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
      postedAt: true,
    } as const;

    const rangeWhere = hasRange
      ? {
          ...where,
          createdAt: {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toExclusive ? { lt: toExclusive } : {}),
          },
        }
      : where;

    if (hasRange) {
      const [opening, total, movements] = await Promise.all([
        fromDate
          ? prisma.stockMovement.aggregate({
              where: { ...where, createdAt: { lt: fromDate } },
              _sum: { qtyDelta: true },
            })
          : Promise.resolve({ _sum: { qtyDelta: 0 } }),
        prisma.stockMovement.count({ where: rangeWhere }),
        prisma.stockMovement.findMany({
          where: rangeWhere,
          orderBy: [{ createdAt: 'asc' }, { postedAt: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
          select: movementSelect,
        }),
      ]);

      const openingBase = opening._sum.qtyDelta ?? 0;
      let balance = openingBase;
      if (movements.length > 0) {
        const first = movements[0];
        const before = await prisma.stockMovement.aggregate({
          where: {
            AND: [
              rangeWhere,
              {
                OR: [
                  { createdAt: { lt: first.createdAt } },
                  { createdAt: first.createdAt, postedAt: { lt: first.postedAt } },
                  {
                    createdAt: first.createdAt,
                    postedAt: first.postedAt,
                    id: { lt: first.id },
                  },
                ],
              },
            ],
          },
          _sum: { qtyDelta: true },
        });
        balance += before._sum.qtyDelta ?? 0;
      }

      const openingBalance = balance;
      const mapped = movements.map(({ postedAt: _postedAt, ...movement }) => {
        balance += movement.qtyDelta;
        return { ...movement, unitCost: Number(movement.unitCost), balance };
      });

      return NextResponse.json({
        product,
        openingBalance,
        hasMore: page * limit < total,
        from: fromParam,
        to: toParam,
        movements: mapped,
        pagination: buildPagination(page, limit, total),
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
        skip,
        take: limit,
        select: movementSelect,
      }),
    ]);

    const totalSum = total._sum.qtyDelta ?? 0;
    let balance = totalSum;
    if (recent.length > 0) {
      const first = recent[0];
      const newer = await prisma.stockMovement.aggregate({
        where: {
          AND: [
            where,
            {
              OR: [
                { postedAt: { gt: first.postedAt } },
                { postedAt: first.postedAt, id: { gt: first.id } },
              ],
            },
          ],
        },
        _sum: { qtyDelta: true },
      });
      balance -= newer._sum.qtyDelta ?? 0;
    }

    const descending = recent.map(({ postedAt: _postedAt, ...movement }) => {
      const currentBalance = balance;
      balance -= movement.qtyDelta;
      return { ...movement, unitCost: Number(movement.unitCost), balance: currentBalance };
    });
    const currentTotal = total._count._all;

    return NextResponse.json({
      product,
      openingBalance: balance,
      hasMore: page * limit < currentTotal,
      from: null,
      to: null,
      movements: [...descending].reverse(),
      pagination: buildPagination(page, limit, currentTotal),
    });
  } catch (error) {
    logError('[GET /api/inventory/movements]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
