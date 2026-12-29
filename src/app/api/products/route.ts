export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { productFormSchema } from '@/features/products/schemas';
import { resolveBranchPricing } from '@/features/products/branchPricing';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import { authenticateRole, requireActiveDevice } from '@/core/auth/requireRole';
import { recordPriceChange } from '@/features/products/priceHistory';
import { validateProductReferences } from '@/features/products/references';
import { logError } from '@/core/observability/logger';
import { applyBranchQuickOrder } from '@/features/products/quickOrder';
// GET /api/products?search=&page=&limit=&sort=&order=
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
    const search = searchParams.get('search') ?? '';
    const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
    const limit = Math.min(100, parseInt(searchParams.get('limit') ?? '20', 10));
    const skip = (page - 1) * limit;
    // Sort support
    const sortParam = searchParams.get('sort') ?? 'name';
    const orderParam = searchParams.get('order') ?? 'asc';
    const validSortFields = ['name', 'sku', 'defaultPrice', 'createdAt'] as const;
    type SortField = (typeof validSortFields)[number];
    const sortField: SortField = validSortFields.includes(sortParam as SortField)
      ? (sortParam as SortField)
      : 'name';
    const sortOrder: 'asc' | 'desc' = orderParam === 'desc' ? 'desc' : 'asc';
    // status: active (default) | inactive | all
    const statusParam = searchParams.get('status') ?? 'active';
    const deletedFilter =
      statusParam === 'inactive'
        ? { deletedAt: { not: null } }
        : statusParam === 'all'
          ? {}
          : { deletedAt: null };
    // Facet filters — ignore malformed ids instead of failing the query
    const uuid = (value: string | null) =>
      value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
        ? value
        : null;
    const itemTypeFilter = searchParams.get('itemType');
    const itemType = (Object.values(ITEM_TYPE) as string[]).includes(itemTypeFilter ?? '')
      ? itemTypeFilter!
      : null;
    const stockOnly = searchParams.get('stockOnly') === '1';
    const unitId = uuid(searchParams.get('unitId'));
    const categoryId = uuid(searchParams.get('categoryId'));
    const brandId = uuid(searchParams.get('brandId'));
    const where = {
      tenantId,
      ...deletedFilter,
      ...(itemType ? { itemType } : {}),
      ...(stockOnly ? { itemType: { notIn: [ITEM_TYPE.SRV, ITEM_TYPE.NON_INV] } } : {}),
      ...(unitId ? { unitId } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(brandId ? { brandId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { sku: { contains: search, mode: 'insensitive' as const } },
              { barcode: { contains: search, mode: 'insensitive' as const } },
              { baseBarcode: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortField]: sortOrder },
        include: {
          unitRef: { select: { code: true, name: true } },
          categoryRef: { select: { id: true, name: true } },
          brandRef: { select: { id: true, name: true } },
          branchProducts: {
            where: branchId ? { branchId } : { branchId: '00000000-0000-0000-0000-000000000000' },
            take: 1,
            select: {
              baseCost: true,
              basePrice: true,
              priceScheme: true,
              margin: true,
              autoUpdatePrice: true,
              quickOrder: true,
            },
          },
          _count: {
            select: {
              inventoryBatches: {
                where: {
                  deletedAt: null,
                  isBlocked: false,
                  ...(branchId
                    ? { branchId }
                    : { branchId: '00000000-0000-0000-0000-000000000000' }),
                },
              },
            },
          },
        },
      }),
      prisma.product.count({ where }),
    ]);
    return NextResponse.json({
      data: products.map(({ branchProducts, ...product }) => ({
        ...product,
        ...resolveBranchPricing(product, branchProducts?.[0]),
        quickOrder: branchProducts?.[0]?.quickOrder ?? null,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    logError('[GET /api/products]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
// POST /api/products
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    if (!branchId) {
      return NextResponse.json({ error: 'Missing branch context' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = productFormSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const {
      itemType,
      trackExpiry,
      sku,
      name,
      categoryId,
      brandId,
      rack,
      reorderPoint,
      note,
      baseUnitId,
      baseCost,
      baseBarcode,
      conversions,
      priceScheme,
      basePrice,
      margin,
      autoUpdatePrice,
      quickOrder,
      priceTiers,
    } = parsed.data;

    const refError = await validateProductReferences(prisma as any, tenantId, {
      categoryId,
      brandId,
      baseUnitId,
      conversions,
      priceTiers,
    });
    if (refError) {
      return NextResponse.json({ error: refError }, { status: 400 });
    }

    // SKU uniqueness check includes soft-deleted rows because the DB unique key covers them.
    const existingBySku = await prisma.product.findFirst({
      where: { tenantId, sku },
      select: { id: true, deletedAt: true },
    });
    if (existingBySku) {
      if (existingBySku.deletedAt) {
        return NextResponse.json(
          {
            field: 'sku',
            code: 'SKU_INACTIVE',
            error: 'Kode item sudah dipakai produk nonaktif. Aktifkan kembali produk lama.',
            productId: existingBySku.id,
          },
          { status: 409 },
        );
      }
      return NextResponse.json({ field: 'sku', code: 'DUPLICATE_SKU' }, { status: 409 });
    }

    // Barcode uniqueness check (baseBarcode)
    if (baseBarcode) {
      const [barcodeOnProduct, barcodeOnConversion] = await Promise.all([
        prisma.product.findFirst({
          where: { tenantId, baseBarcode, deletedAt: null },
          select: { id: true },
        }),
        prisma.unitConversion.findFirst({
          where: { tenantId, barcode: baseBarcode, deletedAt: null },
          select: { id: true },
        }),
      ]);
      if (barcodeOnProduct || barcodeOnConversion) {
        return NextResponse.json({ field: 'barcode', code: 'DUPLICATE_BARCODE' }, { status: 409 });
      }
    }

    // priceScheme guard
    if (priceScheme !== 'SINGLE' && priceTiers.length === 0) {
      return NextResponse.json(
        { error: 'Skema harga selain Satu Harga membutuhkan minimal satu baris harga' },
        { status: 400 },
      );
    }

    // A conversion unit may appear only once per product
    const convUnitIds = conversions.map((c) => c.unitId);
    if (new Set(convUnitIds).size !== convUnitIds.length) {
      return NextResponse.json(
        { error: 'Konversi satuan memiliki satuan duplikat' },
        { status: 409 },
      );
    }

    // Atomic create
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          tenantId,
          sku,
          name,
          itemType,
          trackExpiry,
          note: note ?? null,
          baseCost,
          baseBarcode: baseBarcode ?? null,
          rack: rack ?? null,
          priceScheme,
          basePrice,
          margin,
          autoUpdatePrice,
          baseUnitId: baseUnitId ?? null,
          categoryId: categoryId ?? null,
          brandId: brandId ?? null,
          defaultPrice: basePrice,
          unitId: baseUnitId ?? null,
          reorderPoint: reorderPoint ?? 0,
        },
      });

      await tx.productBranch.upsert({
        where: { tenantId_branchId_productId: { tenantId, branchId, productId: created.id } },
        update: {
          baseCost,
          basePrice,
          priceScheme,
          margin,
          autoUpdatePrice,
        },
        create: {
          tenantId,
          branchId,
          productId: created.id,
          baseCost,
          basePrice,
          priceScheme,
          margin,
          autoUpdatePrice,
        },
      });

      if (typeof quickOrder === 'number') {
        await applyBranchQuickOrder(tx, {
          tenantId,
          branchId,
          productId: created.id,
          quickOrder,
        });
      }

      await recordPriceChange(tx, {
        tenantId,
        branchId,
        productId: created.id,
        oldPrice: 0,
        newPrice: basePrice,
        source: 'create',
        changedBy: auth.payload.userName ?? null,
      });

      if (conversions.length > 0) {
        await tx.unitConversion.createMany({
          data: conversions.map((c) => ({
            tenantId,
            productId: created.id,
            unitId: c.unitId,
            conversionFactor: c.conversionFactor,
            barcode: c.barcode ?? null,
            unitCost: c.unitCost,
          })),
        });
      }

      if (priceTiers.length > 0) {
        await tx.priceTier.createMany({
          data: priceTiers.map((t) => ({
            productId: created.id,
            unitId: t.unitId,
            branchId,
            priceScheme,
            qtyFrom: t.qtyFrom ?? null,
            qtyTo: t.qtyTo ?? null,
            customerGroupId: t.customerGroupId ?? null,
            price: t.price,
          })),
        });
      }

      return created;
    });

    return NextResponse.json(
      { id: product.id, sku: product.sku, name: product.name, itemType: product.itemType },
      { status: 201 },
    );
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002'
    ) {
      return NextResponse.json(
        { field: 'sku', code: 'DUPLICATE_SKU', error: 'Kode item sudah digunakan' },
        { status: 409 },
      );
    }
    logError('[POST /api/products]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
