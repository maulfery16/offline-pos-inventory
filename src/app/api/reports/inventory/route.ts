export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { dateFromInput, dateStampWIB } from '@/features/inventory/documents';
import { logError } from '@/core/observability/logger';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseDate(value: string | null, fallback: string): string {
  if (!value) return fallback;
  return DATE_RE.test(value) && !Number.isNaN(Date.parse(value)) ? value : '';
}

// GET /api/reports/inventory?from=YYYY-MM-DD&to=YYYY-MM-DD
// Recap per product: opening, stock in/out, closing, and movement values.
export async function GET(request: NextRequest) {
  const auth = await authenticateRole(request, ['admin', 'owner']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }

  const today = dateStampWIB(new Date());
  const defaultFrom = `${today.slice(0, 4)}-${today.slice(4, 6)}-01`;
  const defaultTo = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`;

  const { searchParams } = request.nextUrl;
  const fromStr = parseDate(searchParams.get('from'), defaultFrom);
  const toStr = parseDate(searchParams.get('to'), defaultTo);
  if (!fromStr || !toStr) {
    return NextResponse.json({ error: 'Rentang tanggal tidak valid' }, { status: 400 });
  }
  const from = dateFromInput(fromStr);
  const toExclusive = new Date(dateFromInput(toStr).getTime() + 24 * 60 * 60 * 1000);

  const requestedBranch = searchParams.get('branchId');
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
    if (!branch) {
      return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 404 });
    }
    scopeBranch = requestedBranch;
  }

  try {
    const baseWhere = { tenantId, ...(scopeBranch ? { branchId: scopeBranch } : {}) };
    const [openingGroups, periodMovements, currentBatches] = await Promise.all([
      prisma.stockMovement.groupBy({
        by: ['productId'],
        where: { ...baseWhere, createdAt: { lt: from } },
        _sum: { qtyDelta: true },
      }),
      prisma.stockMovement.findMany({
        where: { ...baseWhere, createdAt: { gte: from, lt: toExclusive } },
        select: { productId: true, qtyDelta: true, unitCost: true },
      }),
      prisma.inventoryBatch.findMany({
        where: { ...baseWhere, deletedAt: null },
        select: { currentQty: true, unitCost: true },
      }),
    ]);

    const productIds = new Set<string>();
    openingGroups.forEach((group) => productIds.add(group.productId));
    periodMovements.forEach((movement) => productIds.add(movement.productId));

    const products = productIds.size
      ? await prisma.product.findMany({
          where: { id: { in: Array.from(productIds) }, tenantId },
          select: { id: true, name: true, sku: true },
        })
      : [];
    const productById = new Map(products.map((product) => [product.id, product]));

    const rows = new Map<
      string,
      { openingQty: number; inQty: number; outQty: number; inValue: number; outValue: number }
    >();
    const rowFor = (productId: string) => {
      const existing = rows.get(productId);
      if (existing) return existing;
      const created = { openingQty: 0, inQty: 0, outQty: 0, inValue: 0, outValue: 0 };
      rows.set(productId, created);
      return created;
    };

    openingGroups.forEach((group) => {
      rowFor(group.productId).openingQty = group._sum.qtyDelta ?? 0;
    });
    periodMovements.forEach((movement) => {
      const row = rowFor(movement.productId);
      const value = Math.abs(movement.qtyDelta) * Number(movement.unitCost);
      if (movement.qtyDelta >= 0) {
        row.inQty += movement.qtyDelta;
        row.inValue += value;
      } else {
        row.outQty += Math.abs(movement.qtyDelta);
        row.outValue += value;
      }
    });

    const data = Array.from(rows.entries())
      .map(([productId, row]) => {
        const product = productById.get(productId);
        return {
          productId,
          productName: product?.name ?? productId,
          sku: product?.sku ?? '',
          openingQty: row.openingQty,
          inQty: row.inQty,
          outQty: row.outQty,
          closingQty: row.openingQty + row.inQty - row.outQty,
          inValue: row.inValue,
          outValue: row.outValue,
        };
      })
      .sort((a, b) => a.productName.localeCompare(b.productName, 'id'));

    const summary = data.reduce(
      (acc, row) => {
        acc.inQty += row.inQty;
        acc.outQty += row.outQty;
        acc.inValue += row.inValue;
        acc.outValue += row.outValue;
        return acc;
      },
      { inQty: 0, outQty: 0, inValue: 0, outValue: 0 },
    );

    const currentValue = currentBatches.reduce(
      (sum, batch) => sum + batch.currentQty * Number(batch.unitCost),
      0,
    );
    const currentQty = currentBatches.reduce((sum, batch) => sum + batch.currentQty, 0);

    return NextResponse.json({
      from: fromStr,
      to: toStr,
      branchId: scopeBranch,
      summary: {
        ...summary,
        productCount: data.length,
        currentQty,
        currentValue,
      },
      rows: data,
    });
  } catch (error) {
    logError('[GET /api/reports/inventory]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
