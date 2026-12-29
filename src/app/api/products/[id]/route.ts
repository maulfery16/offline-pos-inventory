export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole, requireActiveDevice } from '@/core/auth/requireRole';
import { validateProductReferences } from '@/features/products/references';
import {
  resolveBranchPricing,
  selectPriceTiers,
  unitConversionCost,
} from '@/features/products/branchPricing';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';
import { recordPriceChange } from '@/features/products/priceHistory';
import { effectiveBasePrice } from '@/features/pos/priceResolver';
import { applyBranchQuickOrder } from '@/features/products/quickOrder';


interface RouteContext {
  params: Promise<{ id: string }>;
}

// GET /api/products/[id] — full detail with conversions + priceTiers
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const product = await prisma.product.findFirst({
      where: { id: id, tenantId, deletedAt: null },
      include: {
        categoryRef: { select: { id: true, name: true } },
        brandRef:    { select: { id: true, name: true } },
        unitRef:     { select: { id: true, code: true, name: true } },
        baseUnit:    { select: { id: true, code: true, name: true } },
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
        unitConversions: {
          where: { deletedAt: null },
          include: { unit: { select: { id: true, code: true, name: true } } },
          orderBy: { conversionFactor: 'asc' },
        },
        priceTiers: {
          where: {
            deletedAt: null,
            ...(branchId ? { OR: [{ branchId }, { branchId: null }] } : { branchId: null }),
          },
          include: {
            unit: { select: { id: true, code: true, name: true } },
            customerGroup: { select: { id: true, name: true, priceLevel: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    const branchSetting = product.branchProducts?.[0];
    const pricing = resolveBranchPricing(product, branchSetting);
    const {
      branchProducts: _branchProducts,
      unitConversions: rawConversions,
      priceTiers: rawTiers,
      ...rest
    } = product;
    const priceTiers = selectPriceTiers(rawTiers, branchId ?? '');
    const unitConversions = branchSetting
      ? rawConversions.map((conversion) => ({
          ...conversion,
          unitCost: unitConversionCost(pricing.baseCost, conversion.conversionFactor),
        }))
      : rawConversions;

    return NextResponse.json({
      ...rest,
      ...pricing,
      quickOrder: branchSetting?.quickOrder ?? null,
      unitConversions,
      priceTiers,
    });
  } catch (error) {
    logError('[GET /api/products/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/products/[id] — soft delete
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const auth = await authenticateRole(request, ['admin']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const deleted = await prisma.$transaction(async (tx) => {
      const result = await tx.product.updateMany({
        where: { id: id, tenantId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (result.count === 0) return false;
      // Deleted products must not keep occupying quick-grid slots in any branch.
      await tx.productBranch.updateMany({
        where: { tenantId, productId: id },
        data: { quickOrder: null },
      });
      return true;
    });

    if (!deleted) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    await writeAudit({
      tenantId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'product.delete',
      entityType: 'product',
      entityId: id,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError('[DELETE /api/products/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/products/[id] — full replace: conversions + priceTiers atomic
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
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

    // 1. Find existing product
    const existing = await prisma.product.findFirst({
      where: { id: id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    // 2. Parse + validate body
    const { productFormSchema } = await import('@/features/products/schemas');
    const body = await request.json();
    const parsed = productFormSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validasi gagal', details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const data = parsed.data;

    const refError = await validateProductReferences(prisma as any, tenantId, {
      categoryId: data.categoryId,
      brandId: data.brandId,
      baseUnitId: data.baseUnitId,
      conversions: data.conversions,
      priceTiers: data.priceTiers,
    });
    if (refError) {
      return NextResponse.json({ error: refError }, { status: 400 });
    }

    // 3. Reclassify guard: INV/ASM → SRV/NON-INV with active stock
    const invTypes = ['INV', 'ASM'] as const;
    const nonStockTypes = ['SRV', 'NON-INV'] as const;
    const wasStock = invTypes.includes(existing.itemType as 'INV' | 'ASM');
    const becomesNonStock = nonStockTypes.includes(data.itemType as 'SRV' | 'NON-INV');
    if (wasStock && becomesNonStock) {
      const agg = await prisma.inventoryBatch.aggregate({
        where: { productId: id, deletedAt: null },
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

    // 4. SKU uniqueness including inactive rows (the DB unique key covers both)
    const skuConflict = await prisma.product.findFirst({
      where: { tenantId, sku: data.sku, NOT: { id: id } },
      select: { id: true, deletedAt: true },
    });
    if (skuConflict) {
      if (skuConflict.deletedAt) {
        return NextResponse.json(
          {
            field: 'sku',
            code: 'SKU_INACTIVE',
            error: 'Kode item sudah dipakai produk nonaktif. Aktifkan kembali produk lama.',
            productId: skuConflict.id,
          },
          { status: 409 },
        );
      }
      return NextResponse.json({ field: 'sku', code: 'DUPLICATE_SKU' }, { status: 409 });
    }

    // 5. baseUnitId change guard: new baseUnitId must not conflict with active conversion unitId
    if (data.baseUnitId && data.baseUnitId !== existing.baseUnitId) {
      const conflictConv = await prisma.unitConversion.findFirst({
        where: { productId: id, unitId: data.baseUnitId, deletedAt: null },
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
          NOT: { id: id },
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
          NOT: { productId: id },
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

    const existingBranch = await prisma.productBranch.findUnique({
      where: { tenantId_branchId_productId: { tenantId, branchId, productId: id } },
      select: { basePrice: true },
    });
    const oldPrice = effectiveBasePrice(
      existingBranch ? existingBranch.basePrice : existing.basePrice,
      existing.defaultPrice,
    );

    // 9. Atomic transaction
    await prisma.$transaction(async (tx) => {
      // Update master identity (pricing lives per branch)
      await tx.product.updateMany({
        where: { id: id, tenantId },
        data: {
          sku:         data.sku,
          name:        data.name,
          itemType:    data.itemType,
          trackExpiry: data.trackExpiry,
          note:        data.note ?? null,
          baseBarcode: data.baseBarcode ?? null,
          rack:        data.rack ?? null,
          reorderPoint: data.reorderPoint ?? 0,
          baseUnitId:  data.baseUnitId ?? null,
          categoryId:  data.categoryId ?? null,
          brandId:     data.brandId ?? null,
          unitId:       data.baseUnitId ?? null,
        },
      });

      await tx.productBranch.upsert({
        where: { tenantId_branchId_productId: { tenantId, branchId, productId: id } },
        update: {
          baseCost: data.baseCost,
          basePrice: data.basePrice,
          priceScheme: data.priceScheme,
          margin: data.margin,
          autoUpdatePrice: data.autoUpdatePrice,
        },
        create: {
          tenantId,
          branchId,
          productId: id,
          baseCost: data.baseCost,
          basePrice: data.basePrice,
          priceScheme: data.priceScheme,
          margin: data.margin,
          autoUpdatePrice: data.autoUpdatePrice,
        },
      });

      if (data.quickOrder !== undefined) {
        await applyBranchQuickOrder(tx, {
          tenantId,
          branchId,
          productId: id,
          quickOrder: data.quickOrder,
        });
      }

      await recordPriceChange(tx, {
        tenantId,
        branchId,
        productId: id,
        oldPrice,
        newPrice: data.basePrice,
        source: 'edit',
        changedBy: auth.payload.userName ?? null,
      });

      // Soft-delete existing conversions
      await tx.unitConversion.updateMany({
        where: { productId: id, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      // Create new conversions
      if (data.conversions.length > 0) {
        await tx.unitConversion.createMany({
          data: data.conversions.map((c) => ({
            tenantId,
            productId:        id,
            unitId:           c.unitId,
            conversionFactor: c.conversionFactor,
            barcode:          c.barcode ?? null,
            unitCost:         c.unitCost,
          })),
        });
      }

      // Soft-delete existing branch price tiers only; other branches and global defaults stay.
      await tx.priceTier.updateMany({
        where: { productId: id, branchId, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      // Create new branch price tiers
      if (data.priceTiers.length > 0) {
        await tx.priceTier.createMany({
          data: data.priceTiers.map((t) => ({
            productId:       id,
            branchId,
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

    await writeAudit({
      tenantId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'product.update',
      entityType: 'product',
      entityId: id,
      metadata: {
        sku: data.sku,
        name: data.name,
        basePrice: data.basePrice,
        baseCost: data.baseCost,
        priceScheme: data.priceScheme,
        priceTierCount: data.priceTiers.length,
      },
      request,
    });

    return NextResponse.json({ id: id });
  } catch (error) {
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
    logError('[PATCH /api/products/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
