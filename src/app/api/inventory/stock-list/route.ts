export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { EXPIRY_WINDOW_DAYS } from '@/features/inventory/stock';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

interface StockListRow {
  id: string;
  sku: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  rack: string | null;
  reorderPoint: number;
  available: number;
  nearestExpiry: Date | null;
  expiringDays: number | null;
}

interface SummaryRow {
  totalProducts: number;
  lowCount: number;
  expiryCount: number;
}

interface ValueRow {
  totalValue: Prisma.Decimal | number | string;
  activeBatchCount: number;
}

export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const { page, limit, skip } = parsePagination(searchParams);
    const search = (searchParams.get('search') ?? '').trim();
    const rawFilter = searchParams.get('filter');
    const filter = rawFilter === 'low' || rawFilter === 'expiry' ? rawFilter : 'all';

    const now = new Date();
    const nowUtc = now.toISOString();
    const deadline = new Date(now.getTime() + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const deadlineUtc = deadline.toISOString();
    const pattern = `%${search}%`;

    const batchAgg = Prisma.sql`
      SELECT b."productId",
        COALESCE(SUM(b."currentQty") FILTER (
          WHERE NOT b."isBlocked"
            AND (b."expiryDate" IS NULL OR b."expiryDate"::date >= (NOW() AT TIME ZONE 'Asia/Jakarta')::date)
        ), 0)::int AS available,
        MIN(b."expiryDate") FILTER (WHERE NOT b."isBlocked" AND b."currentQty" > 0) AS nearest_expiry
      FROM inventory_batches b
      WHERE b."tenantId" = ${tenantId}::uuid
        AND b."branchId" = ${branchId}::uuid
        AND b."deletedAt" IS NULL
      GROUP BY b."productId"
    `;

    const belongsToBranch = Prisma.sql`
      (
        a."productId" IS NOT NULL
        OR EXISTS (
          SELECT 1 FROM product_branches pb
          WHERE pb."tenantId" = ${tenantId}::uuid
            AND pb."branchId" = ${branchId}::uuid
            AND pb."productId" = p.id
        )
      )
    `;

    const baseCte = Prisma.sql`
      WITH batch_agg AS (${batchAgg}),
      base AS (
        SELECT p.id, p.sku, p.name, p."categoryId", c.name AS "categoryName", p.rack,
          p."reorderPoint", COALESCE(a.available, 0)::int AS available,
          a.nearest_expiry,
          CASE
            WHEN a.nearest_expiry IS NULL THEN NULL
            ELSE CEIL(EXTRACT(EPOCH FROM (a.nearest_expiry - (${nowUtc}::timestamptz AT TIME ZONE 'UTC'))) / 86400)::int
          END AS expiring_days
        FROM products p
        LEFT JOIN batch_agg a ON a."productId" = p.id
        LEFT JOIN categories c ON c.id = p."categoryId" AND c."deletedAt" IS NULL
        WHERE p."tenantId" = ${tenantId}::uuid
          AND p."deletedAt" IS NULL
          AND p."itemType" NOT IN ('SRV', 'NON_INV')
          AND ${belongsToBranch}
          AND (${search} = '' OR p.name ILIKE ${pattern} OR p.sku ILIKE ${pattern})
      )
    `;

    const filterSql =
      filter === 'low'
        ? Prisma.sql`WHERE available <= "reorderPoint"`
        : filter === 'expiry'
          ? Prisma.sql`WHERE nearest_expiry IS NOT NULL AND nearest_expiry <= (${deadlineUtc}::timestamptz AT TIME ZONE 'UTC')`
          : Prisma.empty;

    const [rows, countRows, summaryRows, valueRows, lowItemRows] = await Promise.all([
      prisma.$queryRaw<StockListRow[]>`
        ${baseCte}
        SELECT id, sku, name, "categoryId", "categoryName", rack, "reorderPoint",
          available, nearest_expiry AS "nearestExpiry", expiring_days AS "expiringDays"
        FROM base
        ${filterSql}
        ORDER BY name ASC, sku ASC
        LIMIT ${limit} OFFSET ${skip}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        ${baseCte}
        SELECT COUNT(*)::int AS total FROM base ${filterSql}
      `,
      prisma.$queryRaw<SummaryRow[]>`
        WITH batch_agg AS (${batchAgg})
        SELECT
          COUNT(*) FILTER (WHERE p."itemType" NOT IN ('SRV', 'NON_INV'))::int AS "totalProducts",
          COUNT(*) FILTER (WHERE p."itemType" NOT IN ('SRV', 'NON_INV') AND COALESCE(a.available, 0) <= p."reorderPoint")::int AS "lowCount",
          COUNT(*) FILTER (WHERE p."itemType" NOT IN ('SRV', 'NON_INV') AND a.nearest_expiry IS NOT NULL AND a.nearest_expiry <= (${deadlineUtc}::timestamptz AT TIME ZONE 'UTC'))::int AS "expiryCount"
        FROM products p
        LEFT JOIN batch_agg a ON a."productId" = p.id
        WHERE p."tenantId" = ${tenantId}::uuid AND p."deletedAt" IS NULL
          AND ${belongsToBranch}
      `,
      prisma.$queryRaw<ValueRow[]>`
        SELECT
          COALESCE(SUM(CASE WHEN NOT b."isBlocked" THEN b."currentQty" * b."unitCost" ELSE 0 END), 0) AS "totalValue",
          COUNT(*) FILTER (WHERE b."currentQty" > 0)::int AS "activeBatchCount"
        FROM inventory_batches b
        JOIN products p ON p.id = b."productId" AND p."deletedAt" IS NULL
        WHERE b."tenantId" = ${tenantId}::uuid
          AND b."branchId" = ${branchId}::uuid
          AND b."deletedAt" IS NULL
      `,
      prisma.$queryRaw<StockListRow[]>`
        ${baseCte}
        SELECT id, sku, name, "categoryId", "categoryName", rack, "reorderPoint",
          available, nearest_expiry AS "nearestExpiry", expiring_days AS "expiringDays"
        FROM base
        WHERE available <= "reorderPoint"
        ORDER BY available ASC, name ASC
        LIMIT 5
      `,
    ]);

    const total = countRows[0]?.total ?? 0;
    const summary = summaryRows[0] ?? { totalProducts: 0, lowCount: 0, expiryCount: 0 };
    const value = valueRows[0];

    return NextResponse.json({
      data: rows.map((row) => ({
        id: row.id,
        sku: row.sku,
        name: row.name,
        categoryId: row.categoryId,
        categoryName: row.categoryName,
        rack: row.rack,
        reorderPoint: row.reorderPoint,
        available: Math.max(0, row.available),
        expiringDays: row.expiringDays ?? 999,
      })),
      pagination: buildPagination(page, limit, total),
      summary: {
        totalValue: Number(value?.totalValue ?? 0),
        activeBatchCount: value?.activeBatchCount ?? 0,
        totalProducts: summary.totalProducts,
        lowCount: summary.lowCount,
        expiryCount: summary.expiryCount,
      },
      lowStockItems: lowItemRows.map((row) => ({
        id: row.id,
        name: row.name,
        sku: row.sku,
        available: Math.max(0, row.available),
        reorderPoint: row.reorderPoint,
      })),
    });
  } catch (error) {
    logError('[GET /api/inventory/stock-list]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
