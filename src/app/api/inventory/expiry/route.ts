export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

interface ExpiryRow {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  batchNumber: string | null;
  expiryDate: Date;
  currentQty: number;
  unitCost: string | number;
  isBlocked: boolean;
}

interface BucketRow {
  expired_count: number;
  expired_qty: number;
  expired_value: string | number;
  week_count: number;
  week_qty: number;
  week_value: string | number;
  two_week_count: number;
  two_week_qty: number;
  two_week_value: string | number;
  month_count: number;
  month_qty: number;
  month_value: string | number;
  later_count: number;
  later_qty: number;
  later_value: string | number;
}

interface BlockedRow {
  id: string;
  productName: string;
  batchNumber: string | null;
  currentQty: number;
}

const RANGE_DAYS: Record<string, number | null> = {
  '7': 7,
  '14': 14,
  '30': 30,
  all: null,
};

// GET /api/inventory/expiry?page=&limit=&range=7|14|30|all&sort=fefo|latest|value
// Paginated expiry batches plus bucket summary and blocked-batch list.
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
    const rawRange = searchParams.get('range') ?? '30';
    const range = rawRange in RANGE_DAYS ? rawRange : '30';
    const rangeDays = RANGE_DAYS[range];
    const rawSort = searchParams.get('sort') ?? 'fefo';
    const sort = rawSort === 'latest' || rawSort === 'value' ? rawSort : 'fefo';
    const {
      page: blockedPage,
      limit: blockedLimit,
      skip: blockedSkip,
    } = parsePagination(
      new URLSearchParams({
        page: searchParams.get('blockedPage') ?? '1',
        limit: searchParams.get('blockedLimit') ?? '10',
      }),
    );
    const baseCte = Prisma.sql`
      WITH expiry_rows AS (
        SELECT b.id, b."productId", p.name AS "productName", p.sku, b."batchNumber",
          b."expiryDate", b."currentQty", b."unitCost", b."isBlocked",
          (b."expiryDate"::date - (NOW() AT TIME ZONE 'Asia/Jakarta')::date)::int AS days_left
        FROM inventory_batches b
        JOIN products p ON p.id = b."productId"
        WHERE b."tenantId" = ${tenantId}::uuid
          AND b."branchId" = ${branchId}::uuid
          AND b."deletedAt" IS NULL
          AND p."deletedAt" IS NULL
          AND b."expiryDate" IS NOT NULL
          AND b."currentQty" > 0
      )
    `;
    const rangeWhere =
      rangeDays === null
        ? Prisma.empty
        : Prisma.sql`WHERE days_left <= ${rangeDays}`;
    const orderBy =
      sort === 'latest'
        ? Prisma.sql`ORDER BY "expiryDate" DESC, id ASC`
        : sort === 'value'
          ? Prisma.sql`ORDER BY ("currentQty" * "unitCost") DESC, "expiryDate" ASC, id ASC`
          : Prisma.sql`ORDER BY "expiryDate" ASC, id ASC`;

    const [rows, countRows, bucketRows, blockedRows, blockedTotal] = await Promise.all([
      prisma.$queryRaw<ExpiryRow[]>`
        ${baseCte}
        SELECT id, "productId", "productName", sku, "batchNumber", "expiryDate",
          "currentQty", "unitCost", "isBlocked"
        FROM expiry_rows
        ${rangeWhere}
        ${orderBy}
        LIMIT ${limit} OFFSET ${skip}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        ${baseCte}
        SELECT COUNT(*)::int AS total FROM expiry_rows ${rangeWhere}
      `,
      prisma.$queryRaw<BucketRow[]>`
        ${baseCte}
        SELECT
          COUNT(*) FILTER (WHERE days_left < 0)::int AS expired_count,
          COALESCE(SUM("currentQty") FILTER (WHERE days_left < 0), 0)::int AS expired_qty,
          COALESCE(SUM("currentQty" * "unitCost") FILTER (WHERE days_left < 0), 0) AS expired_value,
          COUNT(*) FILTER (WHERE days_left >= 0 AND days_left <= 7)::int AS week_count,
          COALESCE(SUM("currentQty") FILTER (WHERE days_left >= 0 AND days_left <= 7), 0)::int AS week_qty,
          COALESCE(SUM("currentQty" * "unitCost") FILTER (WHERE days_left >= 0 AND days_left <= 7), 0) AS week_value,
          COUNT(*) FILTER (WHERE days_left > 7 AND days_left <= 14)::int AS two_week_count,
          COALESCE(SUM("currentQty") FILTER (WHERE days_left > 7 AND days_left <= 14), 0)::int AS two_week_qty,
          COALESCE(SUM("currentQty" * "unitCost") FILTER (WHERE days_left > 7 AND days_left <= 14), 0) AS two_week_value,
          COUNT(*) FILTER (WHERE days_left > 14 AND days_left <= 30)::int AS month_count,
          COALESCE(SUM("currentQty") FILTER (WHERE days_left > 14 AND days_left <= 30), 0)::int AS month_qty,
          COALESCE(SUM("currentQty" * "unitCost") FILTER (WHERE days_left > 14 AND days_left <= 30), 0) AS month_value,
          COUNT(*) FILTER (WHERE days_left > 30)::int AS later_count,
          COALESCE(SUM("currentQty") FILTER (WHERE days_left > 30), 0)::int AS later_qty,
          COALESCE(SUM("currentQty" * "unitCost") FILTER (WHERE days_left > 30), 0) AS later_value
        FROM expiry_rows
      `,
      prisma.$queryRaw<BlockedRow[]>`
        SELECT b.id, p.name AS "productName", b."batchNumber", b."currentQty"
        FROM inventory_batches b
        JOIN products p ON p.id = b."productId"
        WHERE b."tenantId" = ${tenantId}::uuid
          AND b."branchId" = ${branchId}::uuid
          AND b."deletedAt" IS NULL
          AND p."deletedAt" IS NULL
          AND b."isBlocked" = true
          AND b."currentQty" > 0
        ORDER BY p.name ASC, b."batchNumber" ASC NULLS LAST, b.id ASC
        LIMIT ${blockedLimit} OFFSET ${blockedSkip}
      `,
      prisma.inventoryBatch.count({
        where: {
          tenantId,
          branchId,
          deletedAt: null,
          product: { deletedAt: null },
          isBlocked: true,
          currentQty: { gt: 0 },
        },
      }),
    ]);

    const total = countRows[0]?.total ?? 0;
    const bucket = bucketRows[0];
    const num = (value: string | number | undefined) => Number(value ?? 0);

    return NextResponse.json({
      data: rows.map((row) => ({
        ...row,
        unitCost: Number(row.unitCost),
      })),
      pagination: buildPagination(page, limit, total),
      summary: {
        totalBatches: bucket
          ? bucket.expired_count + bucket.week_count + bucket.two_week_count + bucket.month_count + bucket.later_count
          : 0,
        buckets: {
          expired: {
            count: bucket?.expired_count ?? 0,
            qty: bucket?.expired_qty ?? 0,
            value: num(bucket?.expired_value),
          },
          '7': {
            count: bucket?.week_count ?? 0,
            qty: bucket?.week_qty ?? 0,
            value: num(bucket?.week_value),
          },
          '14': {
            count: bucket?.two_week_count ?? 0,
            qty: bucket?.two_week_qty ?? 0,
            value: num(bucket?.two_week_value),
          },
          '30': {
            count: bucket?.month_count ?? 0,
            qty: bucket?.month_qty ?? 0,
            value: num(bucket?.month_value),
          },
          later: {
            count: bucket?.later_count ?? 0,
            qty: bucket?.later_qty ?? 0,
            value: num(bucket?.later_value),
          },
        },
      },
      blockedBatches: blockedRows,
      blockedPagination: buildPagination(blockedPage, blockedLimit, blockedTotal),
    });
  } catch (error) {
    logError('[GET /api/inventory/expiry]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
