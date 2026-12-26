export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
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
    const auth = await authenticateRole(request, ['admin', 'owner']);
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

    const where: Prisma.TransactionWhereInput = {
      tenantId,
      ...(scopeBranch ? { branchId: scopeBranch } : {}),
      ...(dateFrom || dateTo
        ? {
            transactionDate: {
              ...(dateFrom ? { gte: dateFrom } : {}),
              ...(dateTo ? { lte: dateTo } : {}),
            },
          }
        : {}),
    };
    if (search) {
      const [matchedUsers, matchedCustomers] = await Promise.all([
        prisma.user.findMany({
          where: { tenantId, name: { contains: search, mode: 'insensitive' } },
          select: { id: true },
        }),
        prisma.customer.findMany({
          where: { tenantId, name: { contains: search, mode: 'insensitive' } },
          select: { id: true },
        }),
      ]);
      const searchOr: Prisma.TransactionWhereInput[] = [
        { receiptNumber: { contains: search, mode: 'insensitive' } },
      ];
      if (matchedUsers.length) {
        searchOr.push({ cashierId: { in: matchedUsers.map((u) => u.id) } });
      }
      if (matchedCustomers.length) {
        searchOr.push({ customerId: { in: matchedCustomers.map((c) => c.id) } });
      }
      where.OR = searchOr;
    }

    const [total, transactions] = await Promise.all([
      prisma.transaction.count({ where }),
      prisma.transaction.findMany({
        where,
        orderBy: { transactionDate: 'desc' },
        skip,
        take: limit,
        include: {
          items: { select: { id: true, quantity: true, sellingPrice: true, productId: true } },
        },
      }),
    ]);

    const cashierIds = Array.from(new Set(transactions.map((t) => t.cashierId).filter((v): v is string => !!v)));
    const customerIds = Array.from(new Set(transactions.map((t) => t.customerId).filter((v): v is string => !!v)));
    const [users, customers] = await Promise.all([
      cashierIds.length
        ? prisma.user.findMany({ where: { id: { in: cashierIds }, tenantId }, select: { id: true, name: true } })
        : [],
      customerIds.length
        ? prisma.customer.findMany({ where: { id: { in: customerIds }, tenantId }, select: { id: true, name: true } })
        : [],
    ]);
    const userNameById = new Map(users.map((u) => [u.id, u.name]));
    const customerNameById = new Map(customers.map((c) => [c.id, c.name]));

    return NextResponse.json({
      data: transactions.map((tx) => ({
        id: tx.id,
        receiptNumber: tx.receiptNumber,
        branchId: tx.branchId,
        transactionDate: tx.transactionDate,
        totalAmount: Number(tx.totalAmount),
        discountAmount: Number(tx.discountAmount),
        roundingAmount: Number(tx.roundingAmount),
        paymentMethod: tx.paymentMethod,
        paymentReference: tx.paymentReference,
        status: tx.status,
        voidedAt: tx.voidedAt,
        voidedBy: tx.voidedBy,
        voidReason: tx.voidReason,
        cashierId: tx.cashierId,
        cashierName: tx.cashierId ? userNameById.get(tx.cashierId) ?? '—' : '—',
        customerId: tx.customerId,
        customerName: tx.customerId ? customerNameById.get(tx.customerId) ?? 'Umum' : 'Umum',
        itemCount: tx.items.length,
        totalQty: tx.items.reduce((sum, item) => sum + item.quantity, 0),
      })),
      pagination: buildPagination(page, limit, total),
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
