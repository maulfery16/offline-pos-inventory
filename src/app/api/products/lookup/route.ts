export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

// GET /api/products/lookup?code=... — resolve SKU/barcode/baseBarcode/conversion barcode to one product+unit.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const code = (request.nextUrl.searchParams.get('code') ?? '').trim();
    if (!code || code.length > 100) {
      return NextResponse.json({ error: 'Kode produk tidak valid' }, { status: 400 });
    }

    const productSelect = { id: true } as const;
    const bySku = await prisma.product.findFirst({
      where: { tenantId, deletedAt: null, sku: { equals: code, mode: 'insensitive' } },
      select: productSelect,
    });
    if (bySku) {
      return NextResponse.json({ productId: bySku.id, unitId: null, matchedBy: 'sku' });
    }

    const byBaseBarcode = await prisma.product.findFirst({
      where: { tenantId, deletedAt: null, baseBarcode: code },
      select: productSelect,
    });
    if (byBaseBarcode) {
      return NextResponse.json({ productId: byBaseBarcode.id, unitId: null, matchedBy: 'baseBarcode' });
    }

    const byLegacyBarcode = await prisma.product.findFirst({
      where: { tenantId, deletedAt: null, barcode: code },
      select: productSelect,
    });
    if (byLegacyBarcode) {
      return NextResponse.json({ productId: byLegacyBarcode.id, unitId: null, matchedBy: 'barcode' });
    }

    const byConversion = await prisma.unitConversion.findFirst({
      where: {
        tenantId,
        barcode: code,
        deletedAt: null,
        product: { tenantId, deletedAt: null },
      },
      select: { productId: true, unitId: true },
    });
    if (byConversion) {
      return NextResponse.json({
        productId: byConversion.productId,
        unitId: byConversion.unitId,
        matchedBy: 'conversionBarcode',
      });
    }

    return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 });
  } catch (error) {
    logError('[GET /api/products/lookup]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
