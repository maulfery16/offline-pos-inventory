export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
import { roundMoney } from '@/shared/utils/currency';
import { logError } from '@/core/observability/logger';
import type { MasterType } from '@/features/reports/masterCsv';

const VALID_TYPES: readonly MasterType[] = ['products', 'suppliers', 'customers'];

function contains(q: string) {
  return { contains: q, mode: 'insensitive' as const };
}

interface StockSummaryRow {
  totalStock: number;
  totalStockValue: string | number;
}

// GET /api/reports/master?type=products|suppliers|customers&q=&page=&limit=
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const type = searchParams.get('type');
    if (!type || !VALID_TYPES.includes(type as MasterType)) {
      return NextResponse.json({ error: 'Tipe laporan tidak valid' }, { status: 400 });
    }
    const masterType = type as MasterType;
    const q = (searchParams.get('q') ?? '').trim();
    const { page, limit, skip } = parsePagination(searchParams, 10, 100);

    const [productsCount, suppliersCount, customersCount] = await Promise.all([
      prisma.product.count({ where: { tenantId, deletedAt: null } }),
      prisma.supplier.count({ where: { tenantId, deletedAt: null } }),
      prisma.customer.count({ where: { tenantId, deletedAt: null } }),
    ]);
    const stockRows = await prisma.$queryRaw<StockSummaryRow[]>`
      SELECT
        COALESCE(SUM(b."currentQty"), 0)::int AS "totalStock",
        COALESCE(SUM(b."currentQty" * b."unitCost"), 0) AS "totalStockValue"
      FROM inventory_batches b
      JOIN products p ON p.id = b."productId" AND p."tenantId" = b."tenantId"
      WHERE b."tenantId" = ${tenantId}::uuid
        AND b."branchId" = ${branchId}::uuid
        AND b."deletedAt" IS NULL
        AND p."deletedAt" IS NULL
    `;
    const summary = {
      totalStock: stockRows[0]?.totalStock ?? 0,
      totalStockValue: Number(stockRows[0]?.totalStockValue ?? 0),
    };

    let data: unknown[] = [];
    let total = 0;

    if (masterType === 'products') {
      const where = {
        tenantId,
        deletedAt: null,
        ...(q
          ? {
              OR: [{ sku: contains(q) }, { name: contains(q) }, { barcode: contains(q) }],
            }
          : {}),
      };
      const [count, rows] = await Promise.all([
        prisma.product.count({ where }),
        prisma.product.findMany({
          where,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
          select: {
            id: true,
            sku: true,
            name: true,
            itemType: true,
            basePrice: true,
            categoryRef: { select: { name: true, deletedAt: true } },
            brandRef: { select: { name: true, deletedAt: true } },
            baseUnit: { select: { code: true, deletedAt: true } },
          },
        }),
      ]);
      total = count;
      const productIds = rows.map((row) => row.id);
      const stockRows = productIds.length
        ? await prisma.$queryRaw<
            Array<{ productId: string; stockQty: number; stockValue: unknown }>
          >`
            SELECT
              b."productId" AS "productId",
              COALESCE(SUM(b."currentQty"), 0)::int AS "stockQty",
              COALESCE(SUM(b."currentQty" * b."unitCost"), 0) AS "stockValue"
            FROM inventory_batches b
            WHERE b."tenantId" = ${tenantId}::uuid
              AND b."branchId" = ${branchId}::uuid
              AND b."deletedAt" IS NULL
              AND b."productId" IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))})
            GROUP BY b."productId"
          `
        : [];
      const stockByProduct = new Map(
        stockRows.map((row) => [
          row.productId,
          { qty: Number(row.stockQty), value: roundMoney(Number(row.stockValue)) },
        ]),
      );
      data = rows.map((row) => {
        const stock = stockByProduct.get(row.id);
        return {
          id: row.id,
          sku: row.sku,
          name: row.name,
          itemType: row.itemType,
          categoryName: row.categoryRef && !row.categoryRef.deletedAt ? row.categoryRef.name : null,
          brandName: row.brandRef && !row.brandRef.deletedAt ? row.brandRef.name : null,
          unitName: row.baseUnit && !row.baseUnit.deletedAt ? row.baseUnit.code : null,
          basePrice: Number(row.basePrice),
          stockQty: stock?.qty ?? 0,
          stockValue: stock?.value ?? 0,
        };
      });
    } else if (masterType === 'suppliers') {
      const where = {
        tenantId,
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { code: contains(q) },
                { name: contains(q) },
                { phone: contains(q) },
                { email: contains(q) },
              ],
            }
          : {}),
      };
      const [count, rows] = await Promise.all([
        prisma.supplier.count({ where }),
        prisma.supplier.findMany({
          where,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
          select: { id: true, code: true, name: true, phone: true, email: true },
        }),
      ]);
      total = count;
      data = rows;
    } else {
      const where = {
        tenantId,
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { code: contains(q) },
                { name: contains(q) },
                { phone: contains(q) },
                { email: contains(q) },
              ],
            }
          : {}),
      };
      const [count, rows] = await Promise.all([
        prisma.customer.count({ where }),
        prisma.customer.findMany({
          where,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
          select: {
            id: true,
            code: true,
            name: true,
            phone: true,
            email: true,
            customerGroup: { select: { name: true, discount: true, deletedAt: true } },
          },
        }),
      ]);
      total = count;
      data = rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        phone: row.phone,
        email: row.email,
        groupName: row.customerGroup.deletedAt ? '-' : row.customerGroup.name,
        groupDiscount: row.customerGroup.deletedAt ? 0 : Number(row.customerGroup.discount),
      }));
    }

    return NextResponse.json({
      type: masterType,
      counts: {
        products: productsCount,
        suppliers: suppliersCount,
        customers: customersCount,
      },
      summary,
      data,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/reports/master]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
