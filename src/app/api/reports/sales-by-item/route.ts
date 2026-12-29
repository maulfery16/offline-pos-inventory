export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { wibDate } from '@/features/reports/reportRange';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { roundMoney } from '@/shared/utils/currency';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SORT_SQL = {
  revenue: 'revenue',
  qty: 'qty',
  profit: '(revenue - cogs)',
} as const;
type SortKey = keyof typeof SORT_SQL;

interface SalesRow {
  product_id: string;
  sku: string;
  product_name: string;
  qty: number;
  transaction_count: number;
  revenue: string | number;
  cogs: string | number;
}

interface SummaryRow {
  productCount: number;
  totalQty: number;
  totalRevenue: string | number;
  totalCogs: string | number;
}

// GET /api/reports/sales-by-item?from=&to=&branchId=&q=&sort=&order=&page=&limit=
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

    const fromTs = fromDate.toISOString();
    const toTs = toDate.toISOString();
    const q = (searchParams.get('q') ?? '').trim();
    const sortRaw = searchParams.get('sort') ?? 'revenue';
    const sort: SortKey = sortRaw === 'qty' || sortRaw === 'profit' || sortRaw === 'revenue' ? sortRaw : 'revenue';
    const orderSql = searchParams.get('order') === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const { page, limit, skip } = parsePagination(searchParams, 10, 100);

    const branchFilter = branchIdParam
      ? Prisma.sql`AND t."branchId" = ${branchIdParam}::uuid`
      : Prisma.empty;
    const qFilter = q
      ? Prisma.sql`WHERE (p.name ILIKE ${'%' + q + '%'} OR p.sku ILIKE ${'%' + q + '%'})`
      : Prisma.empty;

    const cte = Prisma.sql`
      WITH item_sales AS (
        SELECT ti."productId" AS product_id,
          SUM(ti.quantity * ti."unitFactor")::int AS qty,
          COUNT(DISTINCT t.id)::int AS transaction_count,
          COALESCE(SUM(ti.quantity * ti."sellingPrice" - ti."discountAmount"), 0) AS revenue,
          COALESCE(SUM((
            SELECT COALESCE(SUM(b."qtyDeducted" * b."costApplied"), 0)
            FROM transaction_item_batches b
            WHERE b."transactionItemId" = ti.id
          )), 0) AS cogs
        FROM transaction_items ti
        JOIN transactions t ON t.id = ti."transactionId"
        WHERE t."tenantId" = ${tenantId}::uuid
          AND t.status <> 'void'
          AND t."transactionDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND t."transactionDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${branchFilter}
        GROUP BY ti."productId"
      ),
      filtered AS (
        SELECT s.*, p.sku, p.name AS product_name
        FROM item_sales s
        JOIN products p ON p.id = s.product_id
        ${qFilter}
      )
    `;

    const [rows, countRows, summaryRows, transactionCount] = await Promise.all([
      prisma.$queryRaw<SalesRow[]>`
        ${cte}
        SELECT product_id, sku, product_name, qty, transaction_count, revenue, cogs
        FROM filtered
        ORDER BY ${Prisma.raw(SORT_SQL[sort])} ${orderSql}, product_name ASC, product_id ASC
        LIMIT ${limit} OFFSET ${skip}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        ${cte}
        SELECT COUNT(*)::int AS total FROM filtered
      `,
      prisma.$queryRaw<SummaryRow[]>`
        ${cte}
        SELECT
          COUNT(*)::int AS "productCount",
          COALESCE(SUM(qty), 0)::int AS "totalQty",
          COALESCE(SUM(revenue), 0) AS "totalRevenue",
          COALESCE(SUM(cogs), 0) AS "totalCogs"
        FROM item_sales
      `,
      prisma.transaction.count({
        where: {
          tenantId,
          ...(branchIdParam ? { branchId: branchIdParam } : {}),
          status: { not: 'void' },
          transactionDate: { gte: fromDate, lte: toDate },
        },
      }),
    ]);

    const total = countRows[0]?.total ?? 0;
    const summaryRow = summaryRows[0];
    const totalRevenue = roundMoney(Number(summaryRow?.totalRevenue ?? 0));
    const totalCogs = roundMoney(Number(summaryRow?.totalCogs ?? 0));

    return NextResponse.json({
      from: wibDate(fromDate.getTime()),
      to: wibDate(toDate.getTime()),
      branchId: branchIdParam,
      summary: {
        productCount: summaryRow?.productCount ?? 0,
        totalQty: summaryRow?.totalQty ?? 0,
        totalRevenue,
        totalCogs,
        totalGrossProfit: roundMoney(totalRevenue - totalCogs),
        transactionCount,
      },
      data: rows.map((row) => {
        const revenue = roundMoney(Number(row.revenue));
        const cogs = roundMoney(Number(row.cogs));
        const grossProfit = roundMoney(revenue - cogs);
        return {
          productId: row.product_id,
          sku: row.sku,
          productName: row.product_name,
          qty: Number(row.qty),
          transactionCount: Number(row.transaction_count),
          revenue,
          cogs,
          grossProfit,
          marginPct: revenue > 0 ? roundMoney((grossProfit / revenue) * 100) : 0,
        };
      }),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/reports/sales-by-item]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
