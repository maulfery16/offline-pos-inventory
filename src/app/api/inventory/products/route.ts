export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { resolveBranchPricing } from '@/features/products/branchPricing';
import { logError } from '@/core/observability/logger';

// GET /api/inventory/products — lightweight product/unit reference without batches.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const [products, units, unitConversions] = await Promise.all([
      prisma.product.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          sku: true,
          name: true,
          itemType: true,
          trackExpiry: true,
          categoryId: true,
          categoryRef: { select: { name: true } },
          rack: true,
          reorderPoint: true,
          baseUnitId: true,
          baseBarcode: true,
          barcode: true,
          priceScheme: true,
          basePrice: true,
          defaultPrice: true,
          baseCost: true,
          margin: true,
          autoUpdatePrice: true,
          branchProducts: {
            where: branchId ? { branchId } : { branchId: '00000000-0000-0000-0000-000000000000' },
            take: 1,
            select: {
              baseCost: true,
              basePrice: true,
              priceScheme: true,
              margin: true,
              autoUpdatePrice: true,
            },
          },
        },
      }),
      prisma.unit.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      prisma.unitConversion.findMany({
        where: { tenantId, deletedAt: null, product: { deletedAt: null } },
        orderBy: [{ productId: 'asc' }, { conversionFactor: 'asc' }],
        select: {
          id: true,
          productId: true,
          unitId: true,
          conversionFactor: true,
          barcode: true,
        },
      }),
    ]);

    return NextResponse.json({
      products: products.map(({ branchProducts, categoryRef, ...product }) => ({
        ...product,
        ...resolveBranchPricing(product, branchProducts?.[0]),
        categoryName: categoryRef?.name ?? null,
      })),
      units,
      unitConversions,
    });
  } catch (error) {
    logError('[GET /api/inventory/products]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
