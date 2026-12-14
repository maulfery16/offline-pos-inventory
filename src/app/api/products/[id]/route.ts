export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireRole, requireActiveDevice } from '@/core/auth/requireRole';


interface RouteContext {
  params: { id: string };
}

// GET /api/products/[id] — full detail with conversions + priceTiers
export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const product = await prisma.product.findUnique({
      where: { id: params.id },
      include: {
        categoryRef: { select: { id: true, name: true } },
        brandRef:    { select: { id: true, name: true } },
        unitRef:     { select: { id: true, code: true, name: true } },
        baseUnit:    { select: { id: true, code: true, name: true } },
        unitConversions: {
          where: { deletedAt: null },
          include: { unit: { select: { id: true, code: true, name: true } } },
          orderBy: { conversionFactor: 'asc' },
        },
        priceTiers: {
          where: { deletedAt: null },
          include: {
            unit: { select: { id: true, code: true, name: true } },
            customerGroup: { select: { id: true, name: true, priceLevel: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!product || product.tenantId !== tenantId || product.deletedAt !== null) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    return NextResponse.json(product);
  } catch (error) {
    console.error('[GET /api/products/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PUT /api/products/[id]
export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();
    const { name, barcode, unit, reorderPoint, defaultPrice } = body;

    const product = await prisma.product.updateMany({
      where: { id: params.id, tenantId, deletedAt: null },
      data: {
        ...(name !== undefined && { name }),
        ...(barcode !== undefined && { barcode }),
        ...(unit !== undefined && { unit }),
        ...(reorderPoint !== undefined && { reorderPoint }),
        ...(defaultPrice !== undefined && { defaultPrice }),
      },
    });

    if (product.count === 0) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    const updated = await prisma.product.findFirst({
      where: { id: params.id, tenantId },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('[PUT /api/products/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/products/[id] — soft delete
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const result = await prisma.product.updateMany({
      where: { id: params.id, tenantId, deletedAt: null },
      data: { deletedAt: new Date() },
    });

    if (result.count === 0) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[DELETE /api/products/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/products/[id] — full replace: conversions + priceTiers atomic
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    // 1. Find existing product
    const existing = await prisma.product.findFirst({
      where: { id: params.id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    // 2. Parse + validate body
    const { productFormSchema } = await import('@/features/produk/schemas');
    const body = await request.json();
    const parsed = productFormSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validasi gagal', details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const data = parsed.data;

    // 3. Reclassify guard: INV/ASM → SRV/NON-INV with active stock
    const invTypes = ['INV', 'ASM'] as const;
    const nonStockTypes = ['SRV', 'NON-INV'] as const;
    const wasStock = invTypes.includes(existing.itemType as 'INV' | 'ASM');
    const becomesNonStock = nonStockTypes.includes(data.itemType as 'SRV' | 'NON-INV');
    if (wasStock && becomesNonStock) {
      const agg = await prisma.inventoryBatch.aggregate({
        where: { productId: params.id, deletedAt: null },
        _sum: { currentQty: true },
      });
      const totalQty = agg._sum.currentQty ?? 0;
      if (totalQty > 0) {
        return NextResponse.json(
          { error: 'Produk memiliki stok aktif dan tidak dapat direklasifikasi' },
          { status: 422 }
        );
      }
    }

    // 4. SKU uniqueness (excluding current product)
    const skuConflict = await prisma.product.findFirst({
      where: { tenantId, sku: data.sku, deletedAt: null, NOT: { id: params.id } },
    });
    if (skuConflict) {
      return NextResponse.json({ field: 'sku', code: 'DUPLICATE_SKU' }, { status: 409 });
    }

    // 5. baseUnitId change guard: new baseUnitId must not conflict with active conversion unitId
    if (data.baseUnitId && data.baseUnitId !== existing.baseUnitId) {
      const conflictConv = await prisma.unitConversion.findFirst({
        where: { productId: params.id, unitId: data.baseUnitId, deletedAt: null },
      });
      if (conflictConv) {
        return NextResponse.json(
          { error: 'Satuan dasar baru konflik dengan konversi satuan yang aktif' },
          { status: 400 }
        );
      }
    }

    // 6. Duplicate unit within conversions
    const convUnitIds = data.conversions.map((c) => c.unitId);
    const uniqueConvUnitIds = new Set(convUnitIds);
    if (uniqueConvUnitIds.size !== convUnitIds.length) {
      return NextResponse.json(
        { error: 'Konversi satuan memiliki satuan duplikat' },
        { status: 409 }
      );
    }

    // 7. Barcode uniqueness (excluding records from this product)
    const allBarcodes: string[] = [];
    if (data.baseBarcode) allBarcodes.push(data.baseBarcode);
    for (const c of data.conversions) {
      if (c.barcode) allBarcodes.push(c.barcode);
    }
    if (allBarcodes.length > 0) {
      const productBarcodeConflict = await prisma.product.findFirst({
        where: {
          tenantId,
          deletedAt: null,
          NOT: { id: params.id },
          baseBarcode: { in: allBarcodes },
        },
      });
      if (productBarcodeConflict) {
        return NextResponse.json({ field: 'barcode', code: 'DUPLICATE_BARCODE' }, { status: 409 });
      }
      const convBarcodeConflict = await prisma.unitConversion.findFirst({
        where: {
          tenantId,
          deletedAt: null,
          NOT: { productId: params.id },
          barcode: { in: allBarcodes },
        },
      });
      if (convBarcodeConflict) {
        return NextResponse.json({ field: 'barcode', code: 'DUPLICATE_BARCODE' }, { status: 409 });
      }
    }

    // 8. priceScheme guard
    if (data.priceScheme !== 'SINGLE' && data.priceTiers.length === 0) {
      return NextResponse.json(
        { error: 'Skema harga non-SINGLE memerlukan minimal satu tier harga' },
        { status: 400 }
      );
    }

    // 9. Atomic transaction
    await prisma.$transaction(async (tx) => {
      // Update product
      await tx.product.update({
        where: { id: params.id },
        data: {
          sku:         data.sku,
          name:        data.name,
          itemType:    data.itemType,
          trackExpiry: data.trackExpiry,
          note:        data.note ?? null,
          baseCost:    data.baseCost,
          baseBarcode: data.baseBarcode ?? null,
          rack:        data.rack ?? null,
          priceScheme: data.priceScheme,
          basePrice:   data.basePrice,
          margin:      data.margin,
          autoUpdatePrice: data.autoUpdatePrice,
          baseUnitId:  data.baseUnitId ?? null,
          categoryId:  data.categoryId ?? null,
          brandId:     data.brandId ?? null,
          // backward-compat aliases
          defaultPrice: data.basePrice,
          unitId:       data.baseUnitId ?? null,
        },
      });

      // Soft-delete existing conversions
      await tx.unitConversion.updateMany({
        where: { productId: params.id, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      // Create new conversions
      if (data.conversions.length > 0) {
        await tx.unitConversion.createMany({
          data: data.conversions.map((c) => ({
            tenantId,
            productId:        params.id,
            unitId:           c.unitId,
            conversionFactor: c.conversionFactor,
            barcode:          c.barcode ?? null,
            unitCost:         c.unitCost,
          })),
        });
      }

      // Soft-delete existing price tiers (tombstone ikut tersinkron ke klien)
      await tx.priceTier.updateMany({
        where: { productId: params.id, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      // Create new price tiers
      if (data.priceTiers.length > 0) {
        await tx.priceTier.createMany({
          data: data.priceTiers.map((t) => ({
            productId:       params.id,
            unitId:          t.unitId,
            priceScheme:     data.priceScheme,
            qtyFrom:         t.qtyFrom ?? null,
            qtyTo:           t.qtyTo ?? null,
            customerGroupId: t.customerGroupId ?? null,
            price:           t.price,
          })),
        });
      }
    });

    return NextResponse.json({ id: params.id });
  } catch (error) {
    console.error('[PATCH /api/products/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
