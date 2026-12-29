export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { resolveBranchPricing } from '@/features/products/branchPricing';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/inventory/products?q=&page=&limit= — paginated lightweight product reference.
// GET /api/inventory/products?code=... — exact scan lookup (SKU/barcode/conversion barcode).
// GET /api/inventory/products?ids=uuid,uuid — selected/row product metadata lookup.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const code = (searchParams.get('code') ?? '').trim().slice(0, 100);
    const rawIds = (searchParams.get('ids') ?? '').trim();
    const q = (searchParams.get('q') ?? '').trim().slice(0, 100);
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

    let where: Prisma.ProductWhereInput = { tenantId, deletedAt: null };
    let exactMode = false;
    if (code) {
      exactMode = true;
      where = {
        ...where,
        OR: [
          { sku: { equals: code, mode: 'insensitive' } },
          { baseBarcode: code },
          { barcode: code },
          { unitConversions: { some: { barcode: code, deletedAt: null } } },
        ],
      };
    } else if (rawIds) {
      exactMode = true;
      where = { ...where, id: { in: ids } };
    } else if (q) {
      where = {
        ...where,
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { sku: { contains: q, mode: 'insensitive' } },
          { baseBarcode: { contains: q, mode: 'insensitive' } },
          { barcode: { contains: q, mode: 'insensitive' } },
        ],
      };
    }

    const select: Prisma.ProductSelect = {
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
      baseUnit: { select: { code: true } },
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
    };

    let products;
    let total: number;
    if (exactMode) {
      products = await prisma.product.findMany({
        where,
        orderBy: { name: 'asc' },
        take: code ? 20 : Math.min(100, Math.max(1, ids.length || 1)),
        select,
      });
      total = products.length;
    } else {
      const [count, rows] = await Promise.all([
        prisma.product.count({ where }),
        prisma.product.findMany({
          where,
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
    const [units, unitConversions] = await Promise.all([
      prisma.unit.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      productIds.length
        ? prisma.unitConversion.findMany({
            where: { tenantId, deletedAt: null, productId: { in: productIds } },
            orderBy: [{ productId: 'asc' }, { conversionFactor: 'asc' }],
            select: {
              id: true,
              productId: true,
              unitId: true,
              conversionFactor: true,
              barcode: true,
            },
          })
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      products: products.map(({ branchProducts, categoryRef, baseUnit, ...product }) => ({
        ...product,
        ...resolveBranchPricing(product, branchProducts?.[0]),
        categoryName: categoryRef?.name ?? null,
        baseUnitCode: baseUnit?.code ?? null,
      })),
      units,
      unitConversions,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/inventory/products]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
