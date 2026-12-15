export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';

// GET /api/sync/failures — quarantined offline sales for this tenant.
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const failures = await prisma.syncFailure.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return NextResponse.json({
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
          paymentMethod: payload?.transaction?.payment_method ?? 'tunai',
          itemCount: items.length,
          totalAmount,
          itemNames: items.slice(0, 3).map((item) => item.product_name ?? 'Produk'),
        };
      }),
    });
  } catch (error) {
    console.error('[GET /api/sync/failures]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
