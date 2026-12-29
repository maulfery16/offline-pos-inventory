export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import {
  applyOnlineTransaction,
  TransactionServiceError,
  type OnlineTransactionInput,
} from '@/features/transactions/processTransaction';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/transactions?from=YYYY-MM-DD&to=YYYY-MM-DD&branchId=all&search=&page=1&limit=10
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
    const requestedBranch = searchParams.get('branchId');
    let scopeBranch: string | null = jwtBranchId;
    if (requestedBranch === 'all') {
      if (auth.payload.role !== 'owner') {
        return NextResponse.json({ error: 'Hanya owner dapat melihat semua cabang' }, { status: 403 });
      }
      scopeBranch = null;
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
      if (!branch) return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 404 });
      scopeBranch = requestedBranch;
    }
    const { page, limit, skip } = parsePagination(searchParams, 10, 200);
    const search = searchParams.get('search')?.trim() ?? '';
    const dateFrom = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(`${from}T00:00:00+07:00`) : null;
    const dateTo = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? new Date(`${to}T23:59:59.999+07:00`) : null;

    const filters: Prisma.Sql[] = [Prisma.sql`t."tenantId" = ${tenantId}::uuid`];
    if (scopeBranch) filters.push(Prisma.sql`t."branchId" = ${scopeBranch}::uuid`);
    if (dateFrom) {
      filters.push(
        Prisma.sql`t."transactionDate" >= (${dateFrom.toISOString()}::timestamptz AT TIME ZONE 'UTC')`,
      );
    }
    if (dateTo) {
      filters.push(
        Prisma.sql`t."transactionDate" <= (${dateTo.toISOString()}::timestamptz AT TIME ZONE 'UTC')`,
      );
    }
    if (search) {
      const pattern = `%${search}%`;
      filters.push(
        Prisma.sql`(t."receiptNumber" ILIKE ${pattern} OR u.name ILIKE ${pattern} OR c.name ILIKE ${pattern})`,
      );
    }
    const fromJoins = Prisma.sql`
      FROM transactions t
      LEFT JOIN users u ON u.id = t."cashierId" AND u."tenantId" = t."tenantId"
      LEFT JOIN customers c ON c.id = t."customerId" AND c."tenant_id" = t."tenantId"
      WHERE ${Prisma.join(filters, ' AND ')}
    `;

    const [countRows, rows] = await Promise.all([
      prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(*)::int AS total
        ${fromJoins}
      `,
      prisma.$queryRaw<
        Array<{
          id: string;
          receiptNumber: string;
          branchId: string;
          transactionDate: Date;
          totalAmount: unknown;
          discountAmount: unknown;
          roundingAmount: unknown;
          paymentMethod: string;
          paymentReference: string | null;
          status: string;
          voidedAt: Date | null;
          voidedBy: string | null;
          voidReason: string | null;
          cashierId: string | null;
          cashierName: string | null;
          customerId: string | null;
          customerName: string | null;
          itemCount: number;
          totalQty: number;
        }>
      >`
        SELECT
          t.id,
          t."receiptNumber",
          t."branchId",
          t."transactionDate",
          t."totalAmount",
          t."discountAmount",
          t."roundingAmount",
          t."paymentMethod",
          t."paymentReference",
          t.status,
          t."voidedAt",
          t."voidedBy",
          t."voidReason",
          t."cashierId",
          COALESCE(u.name, '—') AS "cashierName",
          t."customerId",
          COALESCE(c.name, 'Umum') AS "customerName",
          COALESCE((
            SELECT COUNT(*)::int FROM transaction_items ti
            WHERE ti."transactionId" = t.id
          ), 0) AS "itemCount",
          COALESCE((
            SELECT SUM(ti.quantity)::int FROM transaction_items ti
            WHERE ti."transactionId" = t.id
          ), 0) AS "totalQty"
        ${fromJoins}
        ORDER BY t."transactionDate" DESC
        LIMIT ${limit} OFFSET ${skip}
      `,
    ]);

    return NextResponse.json({
      data: rows.map((row) => ({
        id: row.id,
        receiptNumber: row.receiptNumber,
        branchId: row.branchId,
        transactionDate: row.transactionDate,
        totalAmount: Number(row.totalAmount),
        discountAmount: Number(row.discountAmount),
        roundingAmount: Number(row.roundingAmount),
        paymentMethod: row.paymentMethod,
        paymentReference: row.paymentReference,
        status: row.status,
        voidedAt: row.voidedAt,
        voidedBy: row.voidedBy,
        voidReason: row.voidReason,
        cashierId: row.cashierId,
        cashierName: row.cashierId ? row.cashierName ?? '—' : '—',
        customerId: row.customerId,
        customerName: row.customerId ? row.customerName ?? 'Umum' : 'Umum',
        itemCount: Number(row.itemCount),
        totalQty: Number(row.totalQty),
      })),
      pagination: buildPagination(page, limit, Number(countRows[0]?.total ?? 0)),
    });
  } catch (error) {
    logError('[GET /api/transactions]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/transactions — server-authoritative POS checkout.
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['kasir', 'admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    const deviceId = request.headers.get('x-device-id');
    if (!tenantId || !branchId || !deviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }

    const result = await applyOnlineTransaction(prisma, body as OnlineTransactionInput, {
      tenantId,
      branchId,
      deviceId,
      cashierId: auth.payload.userId ?? null,
    });

    return NextResponse.json(
      { ...result, transactionDate: result.transactionDate.toISOString() },
      { status: result.replayed ? 200 : 201 },
    );
  } catch (error) {
    if (error instanceof TransactionServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code, ...(error.details ?? {}) },
        { status: error.status },
      );
    }
    logError('[POST /api/transactions]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
