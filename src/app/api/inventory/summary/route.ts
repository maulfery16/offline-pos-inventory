export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { computeInventorySummary } from '@/features/inventory/stock';

// GET /api/inventory/summary — lightweight sidebar badge counts.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const [products, batches] = await Promise.all([
      prisma.product.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, itemType: true, reorderPoint: true },
      }),
      prisma.inventoryBatch.findMany({
        where: {
          tenantId,
          branchId,
          deletedAt: null,
          product: { deletedAt: null },
        },
        select: { productId: true, currentQty: true, expiryDate: true, isBlocked: true },
      }),
    ]);

    return NextResponse.json(computeInventorySummary(products, batches, new Date()));
  } catch (error) {
    logError('[GET /api/inventory/summary]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
