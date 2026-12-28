export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import {
  resolveBranchPricing,
  selectPriceTiers,
  unitConversionCost,
} from '@/features/products/branchPricing';
import { logError } from '@/core/observability/logger';

// GET /api/pos/catalog — all master data needed by the POS screen in one call.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const [products, batches, units, customers, customerGroups] = await Promise.all([
      prisma.product.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          sku: true,
          name: true,
          itemType: true,
          basePrice: true,
          defaultPrice: true,
          baseCost: true,
          priceScheme: true,
          baseUnitId: true,
          baseBarcode: true,
          barcode: true,
          reorderPoint: true,
          trackExpiry: true,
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
          unitConversions: {
            where: { deletedAt: null },
            orderBy: { conversionFactor: 'asc' },
            select: {
              unitId: true,
              conversionFactor: true,
              barcode: true,
              unitCost: true,
            },
          },
          priceTiers: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'asc' },
            select: {
              unitId: true,
              branchId: true,
              priceScheme: true,
              qtyFrom: true,
              qtyTo: true,
              customerGroupId: true,
              price: true,
            },
          },
        },
      }),
      prisma.inventoryBatch.findMany({
        where: {
          tenantId,
          branchId,
          deletedAt: null,
          currentQty: { gt: 0 },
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
        },
      }),
      prisma.unit.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      prisma.customer.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, customerGroupId: true },
      }),
      prisma.customerGroup.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: [{ priceLevel: 'asc' }, { code: 'asc' }],
        select: { id: true, code: true, name: true, discount: true, priceLevel: true },
      }),
    ]);

    return NextResponse.json({
      products: products.map((p) => {
        const branchSetting = p.branchProducts?.[0];
        const pricing = resolveBranchPricing(p, branchSetting);
        const tiers = selectPriceTiers(p.priceTiers, branchId);
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          itemType: p.itemType,
          basePrice: pricing.basePrice,
          defaultPrice: pricing.defaultPrice,
          baseCost: pricing.baseCost,
          priceScheme: pricing.priceScheme,
          baseUnitId: p.baseUnitId,
          baseBarcode: p.baseBarcode,
          barcode: p.barcode,
          reorderPoint: p.reorderPoint,
          trackExpiry: p.trackExpiry,
          unitConversions: p.unitConversions.map((c) => ({
            unitId: c.unitId,
            conversionFactor: c.conversionFactor,
            barcode: c.barcode,
            unitCost: branchSetting
              ? unitConversionCost(pricing.baseCost, c.conversionFactor)
              : Number(c.unitCost),
          })),
          priceTiers: tiers.map((t) => ({
            unitId: t.unitId,
            priceScheme: t.priceScheme,
            qtyFrom: t.qtyFrom,
            qtyTo: t.qtyTo,
            customerGroupId: t.customerGroupId,
            price: Number(t.price),
          })),
        };
      }),
      batches: batches.map((b) => ({
        id: b.id,
        productId: b.productId,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        receivedDate: b.receivedDate,
        currentQty: b.currentQty,
        unitCost: Number(b.unitCost),
        isBlocked: b.isBlocked,
      })),
      units,
      customers,
      customerGroups: customerGroups.map((g) => ({
        id: g.id,
        code: g.code,
        name: g.name,
        discount: Number(g.discount),
        priceLevel: g.priceLevel,
      })),
    });
  } catch (error) {
    logError('[GET /api/pos/catalog]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
