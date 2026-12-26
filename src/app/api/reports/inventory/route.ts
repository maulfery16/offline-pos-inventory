export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { dateFromInput, dateStampWIB } from '@/features/inventory/documents';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseDate(value: string | null, fallback: string): string {
  if (!value) return fallback;
  return DATE_RE.test(value) && !Number.isNaN(Date.parse(value)) ? value : '';
}

interface ReportRow {
  productId: string;
  productName: string;
  sku: string;
  openingQty: number;
  inQty: number;
  outQty: number;
  closingQty: number;
  inValue: string | number;
  outValue: string | number;
}

interface ReportSummaryRow {
  productCount: number;
  inQty: number;
  outQty: number;
  inValue: string | number;
  outValue: string | number;
}

interface CurrentStockRow {
  currentQty: number;
  currentValue: string | number;
}

// GET /api/reports/inventory?from=YYYY-MM-DD&to=YYYY-MM-DD&page=&limit=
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
    const { page, limit, skip } = parsePagination(searchParams);
    const branchFilter = scopeBranch
      ? Prisma.sql`AND "branchId" = ${scopeBranch}::uuid`
      : Prisma.empty;

    const fromUtc = from.toISOString();
    const toUtc = toExclusive.toISOString();
    const cte = Prisma.sql`
      WITH opening AS (
        SELECT "productId", COALESCE(SUM("qtyDelta"), 0)::int AS opening_qty
        FROM stock_movements
        WHERE "tenantId" = ${tenantId}::uuid
          ${branchFilter}
          AND "createdAt" < (${fromUtc}::timestamptz AT TIME ZONE 'UTC')
        GROUP BY "productId"
      ),
      period AS (
        SELECT "productId",
          COALESCE(SUM(CASE WHEN "qtyDelta" >= 0 THEN "qtyDelta" ELSE 0 END), 0)::int AS in_qty,
          COALESCE(SUM(CASE WHEN "qtyDelta" < 0 THEN -"qtyDelta" ELSE 0 END), 0)::int AS out_qty,
          COALESCE(SUM(CASE WHEN "qtyDelta" >= 0 THEN "qtyDelta" * "unitCost" ELSE 0 END), 0) AS in_value,
          COALESCE(SUM(CASE WHEN "qtyDelta" < 0 THEN -"qtyDelta" * "unitCost" ELSE 0 END), 0) AS out_value
        FROM stock_movements
        WHERE "tenantId" = ${tenantId}::uuid
          ${branchFilter}
          AND "createdAt" >= (${fromUtc}::timestamptz AT TIME ZONE 'UTC')
          AND "createdAt" < (${toUtc}::timestamptz AT TIME ZONE 'UTC')
        GROUP BY "productId"
      ),
      combined AS (
        SELECT p.id AS product_id, p.name AS product_name, p.sku,
          COALESCE(o.opening_qty, 0)::int AS opening_qty,
          COALESCE(pe.in_qty, 0)::int AS in_qty,
          COALESCE(pe.out_qty, 0)::int AS out_qty,
          COALESCE(pe.in_value, 0) AS in_value,
          COALESCE(pe.out_value, 0) AS out_value,
          (COALESCE(o.opening_qty, 0) + COALESCE(pe.in_qty, 0) - COALESCE(pe.out_qty, 0))::int AS closing_qty
        FROM products p
        LEFT JOIN opening o ON o."productId" = p.id
        LEFT JOIN period pe ON pe."productId" = p.id
        WHERE p."tenantId" = ${tenantId}::uuid
          AND (o."productId" IS NOT NULL OR pe."productId" IS NOT NULL)
      )
    `;

    const [rows, countRows, summaryRows, currentRows] = await Promise.all([
      prisma.$queryRaw<ReportRow[]>`
        ${cte}
        SELECT product_id AS "productId", product_name AS "productName", sku,
          opening_qty AS "openingQty", in_qty AS "inQty", out_qty AS "outQty",
          closing_qty AS "closingQty", in_value AS "inValue", out_value AS "outValue"
        FROM combined
        ORDER BY product_name ASC, sku ASC
        LIMIT ${limit} OFFSET ${skip}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        ${cte}
        SELECT COUNT(*)::int AS total FROM combined
      `,
      prisma.$queryRaw<ReportSummaryRow[]>`
        ${cte}
        SELECT
          COUNT(*)::int AS "productCount",
          COALESCE(SUM(in_qty), 0)::int AS "inQty",
          COALESCE(SUM(out_qty), 0)::int AS "outQty",
          COALESCE(SUM(in_value), 0) AS "inValue",
          COALESCE(SUM(out_value), 0) AS "outValue"
        FROM combined
      `,
      prisma.$queryRaw<CurrentStockRow[]>`
        SELECT
          COALESCE(SUM("currentQty"), 0)::int AS "currentQty",
          COALESCE(SUM("currentQty" * "unitCost"), 0) AS "currentValue"
        FROM inventory_batches
        WHERE "tenantId" = ${tenantId}::uuid
          ${branchFilter}
          AND "deletedAt" IS NULL
      `,
    ]);

    const total = countRows[0]?.total ?? 0;
    const summary = summaryRows[0] ?? {
      productCount: 0,
      inQty: 0,
      outQty: 0,
      inValue: 0,
      outValue: 0,
    };
    const current = currentRows[0] ?? { currentQty: 0, currentValue: 0 };

    return NextResponse.json({
      from: fromStr,
      to: toStr,
      branchId: scopeBranch,
      summary: {
        inQty: summary.inQty,
        outQty: summary.outQty,
        inValue: Number(summary.inValue),
        outValue: Number(summary.outValue),
        productCount: summary.productCount,
        currentQty: current.currentQty,
        currentValue: Number(current.currentValue),
      },
      rows: rows.map((row) => ({
        ...row,
        inValue: Number(row.inValue),
        outValue: Number(row.outValue),
      })),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/reports/inventory]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
