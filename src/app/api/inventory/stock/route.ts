export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { resolveBranchPricing } from '@/features/products/branchPricing';
import { logError } from '@/core/observability/logger';
import { computeInventorySummary } from '@/features/inventory/stock';

// GET /api/inventory/stock — branch stock snapshot for inventory screens.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const [products, batches, units, unitConversions] = await Promise.all([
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
            where: { branchId },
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
      prisma.inventoryBatch.findMany({
        where: {
          tenantId,
          branchId,
          deletedAt: null,
          product: { deletedAt: null },
        },
        orderBy: [{ expiryDate: 'asc' }, { receivedDate: 'asc' }],
        select: {
          id: true,
          productId: true,
          batchNumber: true,
          expiryDate: true,
          receivedDate: true,
          currentQty: true,
          unitCost: true,
          isBlocked: true,
          product: { select: { name: true, sku: true } },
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

    const mappedProducts = products.map(({ branchProducts, ...p }) => {
      const pricing = resolveBranchPricing(p, branchProducts?.[0]);
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        itemType: p.itemType,
        trackExpiry: p.trackExpiry,
        categoryId: p.categoryId,
        rack: p.rack,
        reorderPoint: p.reorderPoint,
        baseUnitId: p.baseUnitId,
        baseBarcode: p.baseBarcode,
        barcode: p.barcode,
        priceScheme: pricing.priceScheme,
        basePrice: pricing.basePrice,
        defaultPrice: pricing.defaultPrice,
        baseCost: pricing.baseCost,
      };
    });
    const mappedBatches = batches.map((b) => ({
      id: b.id,
      productId: b.productId,
      productName: b.product.name,
      productSku: b.product.sku,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      receivedDate: b.receivedDate,
      currentQty: b.currentQty,
      unitCost: Number(b.unitCost),
      isBlocked: b.isBlocked,
    }));
    const summary = computeInventorySummary(mappedProducts, mappedBatches, new Date());

    return NextResponse.json({
      products: mappedProducts,
      batches: mappedBatches,
      units,
      unitConversions,
      summary,
    });
  } catch (error) {
    logError('[GET /api/inventory/stock]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
