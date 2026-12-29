export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { wibDate } from '@/features/reports/reportRange';
import { roundMoney } from '@/shared/utils/currency';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/reports/purchase?from=&to=&branchId=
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
    const readPage = (prefix: string) => {
      const params = new URLSearchParams();
      params.set('page', searchParams.get(`${prefix}Page`) ?? '1');
      params.set('limit', searchParams.get(`${prefix}Limit`) ?? '10');
      return parsePagination(params, 10, 100);
    };
    const supplierPage = readPage('supplier');
    const itemPage = readPage('item');
    const returnPage = readPage('return');

    const receiptBranch = branchIdParam
      ? Prisma.sql`AND gr."branchId" = ${branchIdParam}::uuid`
      : Prisma.empty;
    const creditBranch = branchIdParam
      ? Prisma.sql`AND sc."branchId" = ${branchIdParam}::uuid`
      : Prisma.empty;

    const [
      totalsRows,
      supplierRows,
      supplierCountRows,
      itemRows,
      itemCountRows,
      returnRows,
      returnCountRows,
    ] = await Promise.all([
      prisma.$queryRaw<
        Array<{ invoiceCount: number; totalQty: number; totalCogs: unknown }>
      >`
        SELECT
          (
            SELECT COUNT(*)::int
            FROM goods_receipts gr
            WHERE gr."tenantId" = ${tenantId}::uuid
              AND gr."receivedDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
              AND gr."receivedDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
              ${receiptBranch}
          ) AS "invoiceCount",
          COALESCE(SUM(ib."initialQty"), 0)::int AS "totalQty",
          COALESCE(SUM(ib."initialQty" * ib."unitCost"), 0) AS "totalCogs"
        FROM goods_receipts gr
        LEFT JOIN inventory_batches ib ON ib."receiptId" = gr.id
        WHERE gr."tenantId" = ${tenantId}::uuid
          AND gr."receivedDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND gr."receivedDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${receiptBranch}
      `,
      prisma.$queryRaw<
        Array<{
          supplierId: string;
          supplierName: string;
          invoiceCount: number;
          totalQty: number;
          totalCogs: unknown;
        }>
      >`
        SELECT
          gr."supplierId" AS "supplierId",
          s.name AS "supplierName",
          COUNT(DISTINCT gr.id)::int AS "invoiceCount",
          COALESCE(SUM(ib."initialQty"), 0)::int AS "totalQty",
          COALESCE(SUM(ib."initialQty" * ib."unitCost"), 0) AS "totalCogs"
        FROM goods_receipts gr
        JOIN suppliers s ON s.id = gr."supplierId"
        LEFT JOIN inventory_batches ib ON ib."receiptId" = gr.id
        WHERE gr."tenantId" = ${tenantId}::uuid
          AND gr."receivedDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND gr."receivedDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${receiptBranch}
        GROUP BY gr."supplierId", s.name
        ORDER BY "totalCogs" DESC
        LIMIT ${supplierPage.limit} OFFSET ${supplierPage.skip}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(DISTINCT gr."supplierId")::int AS total
        FROM goods_receipts gr
        WHERE gr."tenantId" = ${tenantId}::uuid
          AND gr."receivedDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND gr."receivedDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${receiptBranch}
      `,
      prisma.$queryRaw<
        Array<{
          productId: string;
          sku: string;
          productName: string;
          qty: number;
          totalCogs: unknown;
        }>
      >`
        SELECT
          ib."productId" AS "productId",
          p.sku,
          p.name AS "productName",
          SUM(ib."initialQty")::int AS qty,
          COALESCE(SUM(ib."initialQty" * ib."unitCost"), 0) AS "totalCogs"
        FROM goods_receipts gr
        JOIN inventory_batches ib ON ib."receiptId" = gr.id
        JOIN products p ON p.id = ib."productId"
        WHERE gr."tenantId" = ${tenantId}::uuid
          AND gr."receivedDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND gr."receivedDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${receiptBranch}
        GROUP BY ib."productId", p.sku, p.name
        ORDER BY "totalCogs" DESC
        LIMIT ${itemPage.limit} OFFSET ${itemPage.skip}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(DISTINCT ib."productId")::int AS total
        FROM goods_receipts gr
        JOIN inventory_batches ib ON ib."receiptId" = gr.id
        WHERE gr."tenantId" = ${tenantId}::uuid
          AND gr."receivedDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND gr."receivedDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${receiptBranch}
      `,
      prisma.$queryRaw<
        Array<{
          id: string;
          documentNumber: string;
          supplierName: string;
          creditDate: Date;
          totalCost: unknown;
        }>
      >`
        SELECT
          sc.id,
          sc."documentNumber",
          sc."supplierName",
          sc."creditDate",
          sc."totalCost"
        FROM supplier_credits sc
        WHERE sc."tenantId" = ${tenantId}::uuid
          AND sc.status = 'posted'
          AND sc."creditDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND sc."creditDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${creditBranch}
        ORDER BY sc."creditDate" DESC
        LIMIT ${returnPage.limit} OFFSET ${returnPage.skip}
      `,
      prisma.$queryRaw<Array<{ total: number; totalCost: unknown }>>`
        SELECT
          COUNT(*)::int AS total,
          COALESCE(SUM(sc."totalCost"), 0) AS "totalCost"
        FROM supplier_credits sc
        WHERE sc."tenantId" = ${tenantId}::uuid
          AND sc.status = 'posted'
          AND sc."creditDate" >= (${fromTs}::timestamptz AT TIME ZONE 'UTC')
          AND sc."creditDate" <= (${toTs}::timestamptz AT TIME ZONE 'UTC')
          ${creditBranch}
      `,
    ]);

    const totals = totalsRows[0] ?? { invoiceCount: 0, totalQty: 0, totalCogs: 0 };
    const returns = returnRows.map((row) => ({
      id: row.id,
      documentNumber: row.documentNumber,
      supplierName: row.supplierName,
      creditDate: new Date(row.creditDate).toISOString(),
      totalCost: Number(row.totalCost),
    }));
    const totalReturns = roundMoney(Number(returnCountRows[0]?.totalCost ?? 0));

    return NextResponse.json({
      from: wibDate(fromDate.getTime()),
      to: wibDate(toDate.getTime()),
      branchId: branchIdParam,
      summary: {
        invoiceCount: Number(totals.invoiceCount),
        totalQty: Number(totals.totalQty),
        totalCogs: roundMoney(Number(totals.totalCogs)),
        returnCount: Number(returnCountRows[0]?.total ?? 0),
        totalReturns,
      },
      perSupplier: supplierRows.map((row) => ({
        supplierId: row.supplierId,
        supplierName: row.supplierName,
        invoiceCount: Number(row.invoiceCount),
        totalQty: Number(row.totalQty),
        totalCogs: roundMoney(Number(row.totalCogs)),
      })),
      perItem: itemRows.map((row) => ({
        productId: row.productId,
        sku: row.sku,
        productName: row.productName,
        qty: Number(row.qty),
        totalCogs: roundMoney(Number(row.totalCogs)),
      })),
      returns,
      pagination: {
        suppliers: buildPagination(
          supplierPage.page,
          supplierPage.limit,
          Number(supplierCountRows[0]?.total ?? 0),
        ),
        items: buildPagination(
          itemPage.page,
          itemPage.limit,
          Number(itemCountRows[0]?.total ?? 0),
        ),
        returns: buildPagination(
          returnPage.page,
          returnPage.limit,
          Number(returnCountRows[0]?.total ?? 0),
        ),
      },
    });
  } catch (error) {
    logError('[GET /api/reports/purchase]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
