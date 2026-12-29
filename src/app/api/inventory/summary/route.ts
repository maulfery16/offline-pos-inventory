export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { EXPIRY_WINDOW_DAYS } from '@/features/inventory/stock';

// GET /api/inventory/summary — lightweight sidebar badge counts.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const deadline = new Date(Date.now() + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const [lowRows, expiringCount] = await Promise.all([
      prisma.$queryRaw<Array<{ count: number }>>`
        WITH batch_agg AS (
          SELECT "productId", COALESCE(SUM("currentQty") FILTER (
            WHERE NOT "isBlocked"
              AND ("expiryDate" IS NULL OR "expiryDate"::date >= (NOW() AT TIME ZONE 'Asia/Jakarta')::date)
          ), 0)::int AS qty
          FROM inventory_batches
          WHERE "tenantId" = ${tenantId}::uuid
            AND "branchId" = ${branchId}::uuid
            AND "deletedAt" IS NULL
          GROUP BY "productId"
        )
        SELECT COUNT(*)::int AS count
        FROM products p
        LEFT JOIN batch_agg a ON a."productId" = p.id
        WHERE p."tenantId" = ${tenantId}::uuid
          AND p."deletedAt" IS NULL
          AND p."itemType" NOT IN ('SRV', 'NON-INV')
          AND (
            a."productId" IS NOT NULL
            OR EXISTS (
              SELECT 1 FROM product_branches pb
              WHERE pb."tenantId" = ${tenantId}::uuid
                AND pb."branchId" = ${branchId}::uuid
                AND pb."productId" = p.id
            )
          )
          AND COALESCE(a.qty, 0) <= p."reorderPoint"
      `,
      prisma.inventoryBatch.count({
        where: {
          tenantId,
          branchId,
          deletedAt: null,
          product: { deletedAt: null },
          currentQty: { gt: 0 },
          expiryDate: { not: null, lte: deadline },
        },
      }),
    ]);

    return NextResponse.json({
      lowStockCount: lowRows[0]?.count ?? 0,
      expiringCount,
    });
  } catch (error) {
    logError('[GET /api/inventory/summary]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
