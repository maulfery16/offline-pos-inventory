export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { roundMoney } from '@/shared/utils/currency';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/reports/profit?from=&to=&branchId=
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
    const from = searchParams.get('from');
    const to = searchParams.get('to');
    const range = parseProfitRange(from, to);
    if (!range) {
      return NextResponse.json(
        { error: 'Rentang tanggal tidak valid (YYYY-MM-DD atau ISO)' },
        { status: 400 }
      );
    }
    const { fromDate, toDate } = range;

    const requestedBranch = searchParams.get('branchId');
    let branchIdParam: string | null = jwtBranchId;
    if (requestedBranch === 'all') {
      if (auth.payload.role !== 'owner') {
        return NextResponse.json({ error: 'Hanya owner dapat melihat semua cabang' }, { status: 403 });
      }
      branchIdParam = null;
    } else if (requestedBranch && requestedBranch !== jwtBranchId) {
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
      branchIdParam = requestedBranch;
    }

    const fromTs = fromDate.toISOString();
    const toTs = toDate.toISOString();
    const rangeDays = Math.ceil((toDate.getTime() - fromDate.getTime()) / (24 * 60 * 60 * 1000));
    const dailyBucket: 'day' | 'month' = rangeDays > 366 ? 'month' : 'day';
    const dayExpr =
      dailyBucket === 'month'
        ? Prisma.sql`to_char(date_trunc('month', t."transactionDate" + interval '7 hours'), 'YYYY-MM-DD')`
        : Prisma.sql`to_char(t."transactionDate" + interval '7 hours', 'YYYY-MM-DD')`;
    const breakdownLimit = 10;
    const { page, limit, skip } = parsePagination(searchParams, 10, 100);
    const branchFilter = branchIdParam
      ? Prisma.sql`AND t."branchId" = ${branchIdParam}::uuid`
      : Prisma.empty;

    // Aggregate in the database so large date ranges never load every sale/item row into Node.
    const txMetrics = Prisma.sql`
      WITH tx_metrics AS (
        SELECT
          t.id,
          t."branchId",
          t."cashierId",
          t."customerId",
          t."paymentMethod",
          t."totalAmount",
          t."roundingAmount",
          ${dayExpr} AS day,
          COALESCE((
            SELECT SUM(ti.quantity * ti."sellingPrice" - ti."discountAmount")
            FROM transaction_items ti
            WHERE ti."transactionId" = t.id
          ), 0) AS revenue,
          COALESCE((
            SELECT SUM(b."qtyDeducted" * b."costApplied")
            FROM transaction_item_batches b
            JOIN transaction_items ti ON ti.id = b."transactionItemId"
            WHERE ti."transactionId" = t.id
          ), 0) AS cogs
        FROM transactions t
        WHERE t."tenantId" = ${tenantId}::uuid
          AND t.status <> 'void'
          AND t."transactionDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND t."transactionDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${branchFilter}
      )
    `;

    const txFilters = Prisma.sql`
      WHERE t."tenantId" = ${tenantId}::uuid
        AND t.status <> 'void'
        AND t."transactionDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
        AND t."transactionDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
        ${branchFilter}
    `;

    const [
      totalsRows,
      itemRows,
      itemCountRows,
      dailyRows,
      branchRows,
      cashierRows,
      customerRows,
      paymentRows,
    ] = await Promise.all([
        prisma.$queryRaw<
          Array<{
            transactionCount: number;
            totalRevenue: unknown;
            totalCOGS: unknown;
            totalRounding: unknown;
          }>
        >`
          ${txMetrics}
          SELECT
            COUNT(*)::int AS "transactionCount",
            COALESCE(SUM(revenue), 0) AS "totalRevenue",
            COALESCE(SUM(cogs), 0) AS "totalCOGS",
            COALESCE(SUM("roundingAmount"), 0) AS "totalRounding"
          FROM tx_metrics
        `,
        prisma.$queryRaw<
          Array<{
            productId: string;
            productName: string;
            sku: string;
            quantity: number;
            revenue: unknown;
            cogs: unknown;
          }>
        >`
          SELECT
            ti."productId" AS "productId",
            p.name AS "productName",
            p.sku,
            SUM(ti.quantity)::int AS quantity,
            COALESCE(SUM(ti.quantity * ti."sellingPrice" - ti."discountAmount"), 0) AS revenue,
            COALESCE(SUM((
              SELECT COALESCE(SUM(b."qtyDeducted" * b."costApplied"), 0)
              FROM transaction_item_batches b
              WHERE b."transactionItemId" = ti.id
            )), 0) AS cogs
          FROM transaction_items ti
          JOIN transactions t ON t.id = ti."transactionId"
          JOIN products p ON p.id = ti."productId"
          ${txFilters}
          GROUP BY ti."productId", p.name, p.sku
          ORDER BY revenue DESC, p.name ASC
          LIMIT ${limit} OFFSET ${skip}
        `,
        prisma.$queryRaw<Array<{ total: number }>>`
          SELECT COUNT(DISTINCT ti."productId")::int AS total
          FROM transaction_items ti
          JOIN transactions t ON t.id = ti."transactionId"
          ${txFilters}
        `,
        prisma.$queryRaw<
          Array<{
            date: string;
            transactionCount: number;
            revenue: unknown;
            grossProfit: unknown;
          }>
        >`
          ${txMetrics}
          SELECT
            day AS "date",
            COUNT(*)::int AS "transactionCount",
            COALESCE(SUM(revenue), 0) AS revenue,
            COALESCE(SUM(revenue) - SUM(cogs), 0) AS "grossProfit"
          FROM tx_metrics
          GROUP BY day
          ORDER BY day ASC
        `,
        prisma.$queryRaw<
          Array<{
            branchId: string;
            transactionCount: number;
            totalRevenue: unknown;
            grossProfit: unknown;
          }>
        >`
          ${txMetrics}
          SELECT
            "branchId",
            COUNT(*)::int AS "transactionCount",
            COALESCE(SUM(revenue), 0) AS "totalRevenue",
            COALESCE(SUM(revenue) - SUM(cogs), 0) AS "grossProfit"
          FROM tx_metrics
          GROUP BY "branchId"
          ORDER BY SUM(revenue) DESC
          LIMIT ${breakdownLimit}
        `,
        prisma.$queryRaw<
          Array<{
            cashierId: string | null;
            transactionCount: number;
            totalRevenue: unknown;
          }>
        >`
          ${txMetrics}
          SELECT
            "cashierId",
            COUNT(*)::int AS "transactionCount",
            COALESCE(SUM("totalAmount"), 0) AS "totalRevenue"
          FROM tx_metrics
          GROUP BY "cashierId"
          ORDER BY SUM("totalAmount") DESC
          LIMIT ${breakdownLimit}
        `,
        prisma.$queryRaw<
          Array<{
            customerId: string | null;
            transactionCount: number;
            totalRevenue: unknown;
          }>
        >`
          ${txMetrics}
          SELECT
            "customerId",
            COUNT(*)::int AS "transactionCount",
            COALESCE(SUM("totalAmount"), 0) AS "totalRevenue"
          FROM tx_metrics
          GROUP BY "customerId"
          ORDER BY SUM("totalAmount") DESC
          LIMIT ${breakdownLimit}
        `,
        prisma.$queryRaw<Array<{ paymentMethod: string; amount: unknown }>>`
          ${txMetrics}
          SELECT
            "paymentMethod",
            COALESCE(SUM("totalAmount"), 0) AS amount
          FROM tx_metrics
          GROUP BY "paymentMethod"
        `,
      ]);

    const totals = totalsRows[0] ?? {
      transactionCount: 0,
      totalRevenue: 0,
      totalCOGS: 0,
      totalRounding: 0,
    };
    const totalRevenue = roundMoney(Number(totals.totalRevenue));
    const totalCOGS = roundMoney(Number(totals.totalCOGS));
    const totalRounding = roundMoney(Number(totals.totalRounding));

    const itemSummary = itemRows.map((row) => {
      const revenue = roundMoney(Number(row.revenue));
      const cogs = roundMoney(Number(row.cogs));
      return {
        productId: row.productId,
        productName: row.productName,
        sku: row.sku,
        quantity: Number(row.quantity),
        revenue,
        cogs,
        grossProfit: roundMoney(revenue - cogs),
      };
    });

    const daily = dailyRows.map((row) => ({
      date: row.date,
      transactionCount: Number(row.transactionCount),
      revenue: roundMoney(Number(row.revenue)),
      grossProfit: roundMoney(Number(row.grossProfit)),
    }));

    const branchIds = branchRows.map((row) => row.branchId);
    const branches = branchIds.length
      ? await prisma.branch.findMany({
          where: { id: { in: branchIds }, tenantId },
          select: { id: true, name: true },
        })
      : [];
    const branchNameById = new Map(branches.map((b) => [b.id, b.name]));
    const branchBreakdown = branchRows
      .map((row) => ({
        branchId: row.branchId,
        branchName: branchNameById.get(row.branchId) ?? row.branchId,
        transactionCount: Number(row.transactionCount),
        totalRevenue: roundMoney(Number(row.totalRevenue)),
        grossProfit: roundMoney(Number(row.grossProfit)),
      }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue);

    const paymentBreakdown = { cash: 0, qris: 0, card: 0 };
    for (const row of paymentRows) {
      const method = String(row.paymentMethod ?? '').toLowerCase();
      const amount = Number(row.amount) || 0;
      if (method === 'tunai') paymentBreakdown.cash = roundMoney(paymentBreakdown.cash + amount);
      else if (method === 'qris') paymentBreakdown.qris = roundMoney(paymentBreakdown.qris + amount);
      else if (method === 'kartu') paymentBreakdown.card = roundMoney(paymentBreakdown.card + amount);
    }

    const cashierIds = cashierRows
      .map((row) => row.cashierId)
      .filter((id): id is string => !!id);
    const customerIds = customerRows
      .map((row) => row.customerId)
      .filter((id): id is string => !!id);
    const [cashiers, customers] = await Promise.all([
      cashierIds.length
        ? prisma.user.findMany({
            where: { id: { in: cashierIds }, tenantId },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      customerIds.length
        ? prisma.customer.findMany({
            where: { id: { in: customerIds }, tenantId },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
    ]);
    const cashierNameById = new Map(cashiers.map((c) => [c.id, c.name]));
    const customerNameById = new Map(customers.map((c) => [c.id, c.name]));
    const cashierBreakdown = cashierRows
      .map((row) => ({
        cashierId: row.cashierId,
        cashierName: row.cashierId
          ? cashierNameById.get(row.cashierId) ?? 'Tidak diketahui'
          : 'Tidak diketahui',
        transactionCount: Number(row.transactionCount),
        totalRevenue: roundMoney(Number(row.totalRevenue)),
      }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue);
    const customerBreakdown = customerRows
      .map((row) => ({
        customerId: row.customerId,
        customerName: row.customerId
          ? customerNameById.get(row.customerId) ?? 'Umum'
          : 'Umum',
        transactionCount: Number(row.transactionCount),
        totalRevenue: roundMoney(Number(row.totalRevenue)),
      }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue);

    return NextResponse.json({
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      branchId: branchIdParam,
      totalRevenue,
      totalCOGS,
      totalRounding,
      dailyBucket,
      grossProfit: roundMoney(totalRevenue - totalCOGS),
      grossMarginPct:
        totalRevenue > 0
          ? (((totalRevenue - totalCOGS) / totalRevenue) * 100).toFixed(2)
          : '0.00',
      transactionCount: Number(totals.transactionCount),
      paymentBreakdown,
      items: itemSummary,
      pagination: buildPagination(page, limit, Number(itemCountRows[0]?.total ?? 0)),
      daily,
      branchBreakdown,
      cashierBreakdown,
      customerBreakdown,
    });
  } catch (error) {
    logError('[GET /api/reports/profit]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
