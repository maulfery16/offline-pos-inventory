export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

// GET /api/transactions/recent?limit=20
// Recent posted sales for the current till/device, plus today's posted count.
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['kasir', 'admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    const deviceId = request.headers.get('x-device-id');
    if (!tenantId || !branchId || !deviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const rawLimit = parseInt(request.nextUrl.searchParams.get('limit') ?? '20', 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 20;

    const now = new Date();
    const shifted = new Date(now.getTime() + WIB_OFFSET_MS);
    const dayStart = new Date(
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - WIB_OFFSET_MS,
    );
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const scope = { tenantId, branchId, deviceId, status: 'posted' };
    const [transactions, todayCount] = await Promise.all([
      prisma.transaction.findMany({
        where: scope,
        orderBy: { transactionDate: 'desc' },
        take: limit,
        select: {
          id: true,
          receiptNumber: true,
          transactionDate: true,
          totalAmount: true,
          discountAmount: true,
          roundingAmount: true,
          paymentMethod: true,
          paymentReference: true,
          cashReceived: true,
          status: true,
          items: {
            select: {
              quantity: true,
              sellingPrice: true,
              product: { select: { name: true } },
            },
          },
        },
      }),
      prisma.transaction.count({
        where: { ...scope, transactionDate: { gte: dayStart, lt: dayEnd } },
      }),
    ]);

    return NextResponse.json({
      data: transactions.map((tx) => {
        const totalAmount = Number(tx.totalAmount);
        const cashReceived = tx.cashReceived != null ? Number(tx.cashReceived) : totalAmount;
        return {
          id: tx.id,
          receiptNumber: tx.receiptNumber,
          transactionDate: tx.transactionDate,
          totalAmount,
          discountAmount: Number(tx.discountAmount),
          roundingAmount: Number(tx.roundingAmount),
          paymentMethod: tx.paymentMethod,
          paymentReference: tx.paymentReference,
          cashReceived,
          status: tx.status,
          items: tx.items.map((item) => ({
            name: item.product?.name ?? 'Item',
            quantity: item.quantity,
            sellingPrice: Number(item.sellingPrice),
          })),
        };
      }),
      todayCount,
    });
  } catch (error) {
    logError('[GET /api/transactions/recent]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
