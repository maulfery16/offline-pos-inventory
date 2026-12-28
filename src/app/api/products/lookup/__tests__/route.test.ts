import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  skuMatch: null as { id: string } | null,
  baseBarcodeMatch: null as { id: string } | null,
  legacyBarcodeMatch: null as { id: string } | null,
  conversion: null as { productId: string; unitId: string } | null,
}));

vi.mock('@/core/db/prisma', () => ({
  prisma: {
    product: {
      findFirst: vi.fn(async (args: { where: { sku?: unknown; baseBarcode?: string; barcode?: string } }) => {
        if (args.where.sku) return state.skuMatch;
        if (args.where.baseBarcode) return state.baseBarcodeMatch;
        if (args.where.barcode) return state.legacyBarcodeMatch;
        return null;
      }),
    },
    unitConversion: {
      findFirst: vi.fn(async () => state.conversion),
    },
  },
}));

vi.mock('@/core/auth/requireRole', () => ({
  requireActiveDevice: vi.fn(async () => null),
}));

import { GET } from '.././route';

function request(code: string) {
  return new NextRequest(`http://localhost/api/products/lookup?code=${encodeURIComponent(code)}`, {
    headers: { 'x-tenant-id': 'tenant-1' },
  });
}

describe('GET /api/products/lookup', () => {
  beforeEach(() => {
    state.skuMatch = null;
    state.baseBarcodeMatch = null;
    state.legacyBarcodeMatch = null;
    state.conversion = null;
  });

  it('resolves SKU before barcodes', async () => {
    state.skuMatch = { id: 'p-sku' };
    const res = await GET(request('SKU-1'));
    expect(await res.json()).toEqual({ productId: 'p-sku', unitId: null, matchedBy: 'sku' });
  });

  it('resolves legacy barcode and conversion barcode with its unit', async () => {
    state.legacyBarcodeMatch = { id: 'p-legacy' };
    const legacy = await GET(request('899123'));
    expect((await legacy.json()).matchedBy).toBe('barcode');

    state.legacyBarcodeMatch = null;
    state.conversion = { productId: 'p-box', unitId: 'u-box' };
    const conversion = await GET(request('899999'));
    expect(await conversion.json()).toEqual({
      productId: 'p-box',
      unitId: 'u-box',
      matchedBy: 'conversionBarcode',
    });
  });

  it('returns 404 when no product matches', async () => {
    const res = await GET(request('UNKNOWN'));
    expect(res.status).toBe(404);
  });
});
