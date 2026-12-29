export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import {
  resolveBranchPricing,
  selectPriceTiers,
  unitConversionCost,
} from '@/features/products/branchPricing';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BRANCH_PRICING_SELECT = {
  baseCost: true,
  basePrice: true,
  priceScheme: true,
  margin: true,
  autoUpdatePrice: true,
  quickOrder: true,
} satisfies Prisma.ProductBranchSelect;

const PRODUCT_SELECT = {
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
  unitConversions: {
    where: { deletedAt: null },
    orderBy: { conversionFactor: 'asc' as const },
    select: {
      unitId: true,
      conversionFactor: true,
      barcode: true,
      unitCost: true,
    },
  },
  priceTiers: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' as const },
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
} satisfies Prisma.ProductSelect;

// GET /api/pos/catalog?q=&page=&limit= — paginated POS product page.
// GET /api/pos/catalog?code=... — exact scan lookup (SKU/barcode/conversion barcode).
// GET /api/pos/catalog?ids=uuid,uuid — re-hydrate cart products after reload/conflict.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const code = (searchParams.get('code') ?? '').trim().slice(0, 100);
    const rawIds = (searchParams.get('ids') ?? '').trim();
    const q = (searchParams.get('q') ?? '').trim().slice(0, 100);
    const quickOnly = searchParams.get('quick') === '1' && !code && !rawIds;
    const { page, limit, skip } = parsePagination(searchParams, 25, 100);

    const ids = rawIds
      ? Array.from(
          new Set(
            rawIds
              .split(',')
              .map((value) => value.trim())
              .filter((value) => UUID_RE.test(value)),
          ),
        ).slice(0, 100)
      : [];

    let productWhere: Prisma.ProductWhereInput = { tenantId, deletedAt: null };
    let exactMode = false;
    if (code) {
      exactMode = true;
      productWhere = {
        ...productWhere,
        OR: [
          { sku: { equals: code, mode: 'insensitive' } },
          { baseBarcode: code },
          { barcode: code },
          { unitConversions: { some: { barcode: code, deletedAt: null } } },
        ],
      };
    } else if (rawIds) {
      exactMode = true;
      productWhere = { ...productWhere, id: { in: ids } };
    } else if (q) {
      productWhere = {
        ...productWhere,
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { sku: { contains: q, mode: 'insensitive' } },
          { baseBarcode: { contains: q, mode: 'insensitive' } },
          { barcode: { contains: q, mode: 'insensitive' } },
          {
            unitConversions: {
              some: { barcode: { contains: q, mode: 'insensitive' }, deletedAt: null },
            },
          },
        ],
      };
    }

    const select: Prisma.ProductSelect = {
      ...PRODUCT_SELECT,
      branchProducts: {
        where: { branchId },
        take: 1,
        select: BRANCH_PRICING_SELECT,
      },
    };

    type CatalogProduct = Prisma.ProductGetPayload<{ select: typeof select }>;
    let products: CatalogProduct[];
    let total: number;
    if (quickOnly) {
      const quickWhere: Prisma.ProductBranchWhereInput = {
        tenantId,
        branchId,
        quickOrder: { not: null },
        product: productWhere,
      };
      const [count, quickRows] = await Promise.all([
        prisma.productBranch.count({ where: quickWhere }),
        prisma.productBranch.findMany({
          where: quickWhere,
          orderBy: [{ quickOrder: 'asc' }, { productId: 'asc' }],
          skip,
          take: limit,
          select: { productId: true },
        }),
      ]);
      const orderedIds = quickRows.map((row) => row.productId);
      const rows = orderedIds.length
        ? await prisma.product.findMany({
            where: { id: { in: orderedIds }, tenantId, deletedAt: null },
            select,
          })
        : [];
      const byId = new Map(rows.map((row) => [row.id, row]));
      products = orderedIds
        .map((id) => byId.get(id))
        .filter((row): row is CatalogProduct => Boolean(row));
      total = count;
    } else if (exactMode) {
      products = await prisma.product.findMany({
        where: productWhere,
        orderBy: { name: 'asc' },
        take: ids.length > 0 && rawIds && !code ? ids.length : Math.min(limit, 20),
        select,
      });
      total = products.length;
    } else {
      const [count, rows] = await Promise.all([
        prisma.product.count({ where: productWhere }),
        prisma.product.findMany({
          where: productWhere,
          orderBy: { name: 'asc' },
          skip,
          take: limit,
          select,
        }),
      ]);
      products = rows;
      total = count;
    }

    const productIds = products.map((product) => product.id);
    const [batches, units, customerGroups] = await Promise.all([
      productIds.length
        ? prisma.inventoryBatch.findMany({
            where: {
              tenantId,
              branchId,
              deletedAt: null,
              currentQty: { gt: 0 },
              productId: { in: productIds },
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
          })
        : Promise.resolve([]),
      prisma.unit.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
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
          quickOrder: branchSetting?.quickOrder ?? null,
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
      customerGroups: customerGroups.map((g) => ({
        id: g.id,
        code: g.code,
        name: g.name,
        discount: Number(g.discount),
        priceLevel: g.priceLevel,
      })),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/pos/catalog]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
