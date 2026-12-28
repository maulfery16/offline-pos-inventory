export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

type RouteContext = { params: Promise<{ id: string }> };

// POST /api/products/[id]/reactivate — restore an inactive product
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const product = await prisma.product.findFirst({
      where: { id: id, tenantId, deletedAt: { not: null } },
    });
    if (!product) {
      return NextResponse.json({ error: 'Produk nonaktif tidak ditemukan' }, { status: 404 });
    }

    // SKU/barcode may be used by another product while this one is inactive — check before reactivating
    const skuConflict = await prisma.product.findFirst({
      where: { tenantId, sku: product.sku, deletedAt: null },
      select: { id: true },
    });
    if (skuConflict) {
      return NextResponse.json(
        { error: 'Kode item sudah dipakai produk aktif lain' },
        { status: 409 },
      );
    }

    if (product.baseBarcode) {
      const barcodeConflict = await prisma.product.findFirst({
        where: { tenantId, deletedAt: null, baseBarcode: product.baseBarcode },
        select: { id: true },
      });
      const conversionConflict = await prisma.unitConversion.findFirst({
        where: {
          tenantId,
          deletedAt: null,
          barcode: product.baseBarcode,
          NOT: { productId: product.id },
        },
        select: { id: true },
      });
      if (barcodeConflict || conversionConflict) {
        return NextResponse.json(
          { error: 'Barcode satuan dasar sudah dipakai produk aktif lain' },
          { status: 409 },
        );
      }
    }

    await prisma.product.updateMany({
      where: { id: product.id, tenantId },
      data: { deletedAt: null },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError('[POST /api/products/[id]/reactivate]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
