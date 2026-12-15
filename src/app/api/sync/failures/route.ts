export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { reportError, requestMeta } from '@/core/observability/logger';

// GET /api/sync/failures — quarantined offline sales for this tenant.
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const [failures, priceAnomalies] = await Promise.all([
      prisma.syncFailure.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.transaction.findMany({
        where: { tenantId, hasPriceAnomaly: true, priceAnomalyResolvedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          receiptNumber: true,
          transactionDate: true,
          totalAmount: true,
          discountAmount: true,
          manualDiscountAmount: true,
          roundingAmount: true,
          paymentMethod: true,
        },
      }),
    ]);

    return NextResponse.json({
      priceAnomalies: priceAnomalies.map((tx) => ({
        id: tx.id,
        receiptNumber: tx.receiptNumber,
        transactionDate: tx.transactionDate,
        totalAmount: Number(tx.totalAmount),
        discountAmount: Number(tx.discountAmount),
        manualDiscountAmount: Number(tx.manualDiscountAmount),
        roundingAmount: Number(tx.roundingAmount),
        paymentMethod: tx.paymentMethod,
      })),
      data: failures.map((failure) => {
        const payload = failure.payload as {
          transaction?: { payment_method?: string; created_at?: number };
          items?: Array<{ quantity?: number; selling_price?: number; product_name?: string }>;
        };
        const items = Array.isArray(payload?.items) ? payload.items : [];
        const totalAmount = items.reduce(
          (sum, item) => sum + Number(item.quantity ?? 0) * Number(item.selling_price ?? 0),
          0,
        );
        return {
          id: failure.id,
          transactionId: failure.transactionId,
          error: failure.error,
          createdAt: failure.createdAt,
          deviceId: failure.deviceId,
          payload: failure.payload,
          paymentMethod: payload?.transaction?.payment_method ?? 'tunai',
          itemCount: items.length,
          totalAmount,
          itemNames: items.slice(0, 3).map((item) => item.product_name ?? 'Produk'),
        };
      }),
    });
  } catch (error) {
    // price anomalies are shown on the same admin page as sync failures
    await reportError('[GET /api/sync/failures]', error, requestMeta(request));
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
