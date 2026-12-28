/**
 * Feature: master-data-product-revamp, Task 7.12
 * Integration tests for GET / POST / PATCH / import product handlers,
 * using an in-memory Prisma double (no live DB).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as XLSX from 'xlsx';

const h = vi.hoisted(() => {
  type Row = Record<string, any>;

  const state = {
    products: [] as Row[],
    conversions: [] as Row[],
    tiers: [] as Row[],
    productBranches: [] as Row[],
    priceHistories: [] as Row[],
    failOn: new Set<string>(),
  };

  const matches = (row: Row, where?: Row): boolean => {
    if (!where) return true;
    return Object.entries(where).every(([key, expected]) => {
      if (key === 'NOT') return !matches(row, expected as Row);
      // Prisma treats missing optional columns as NULL
      const actual = row[key] === undefined ? null : row[key];
      if (expected !== null && typeof expected === 'object' && !Array.isArray(expected)) {
        if ('in' in expected) return (expected.in as unknown[]).includes(actual);
        if ('not' in expected) return actual !== (expected as { not: unknown }).not;
      }
      return actual === expected;
    });
  };

  const prisma: any = {
    customerGroup: { count: async ({ where }: any) => where?.id?.in?.length ?? 1 },
    product: {
      findUnique: async ({ where, include }: any) => {
        const p = state.products.find((r) => matches(r, where));
        if (!p) return null;
        if (!include) return { ...p };
        return {
          ...p,
          categoryRef: null,
          brandRef: null,
          unitRef: null,
          baseUnit: null,
          unitConversions: state.conversions.filter(
            (c) => c.productId === p.id && c.deletedAt === null,
          ),
          priceTiers: state.tiers.filter((t) => t.productId === p.id && !t.deletedAt),
          branchProducts: state.productBranches.filter(
            (b) => b.productId === p.id && b.branchId === 'branch-1',
          ),
        };
      },
      findFirst: async ({ where, include }: any) => {
        const p = state.products.find((r) => matches(r, where));
        if (!p) return null;
        if (!include) return { ...p };
        return {
          ...p,
          categoryRef: null,
          brandRef: null,
          unitRef: null,
          baseUnit: null,
          unitConversions: state.conversions.filter(
            (c) => c.productId === p.id && c.deletedAt === null,
          ),
          priceTiers: state.tiers.filter((t) => t.productId === p.id && !t.deletedAt),
          branchProducts: state.productBranches.filter(
            (b) => b.productId === p.id && b.branchId === 'branch-1',
          ),
        };
      },
      create: async ({ data }: any) => {
        if (state.failOn.has('product.create')) throw new Error('injected failure');
        const row = { deletedAt: null, id: `prod-${state.products.length + 1}`, ...data };
        state.products.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const p = state.products.find((r) => matches(r, where));
        if (!p) throw new Error('not found');
        Object.assign(p, data);
        return { ...p };
      },
      updateMany: async ({ where, data }: any) => {
        const rows = state.products.filter((r) => matches(r, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
    productBranch: {
      findUnique: async ({ where }: any) => {
        const { tenantId, branchId, productId } = where.tenantId_branchId_productId;
        const row = state.productBranches.find(
          (r) =>
            r.tenantId === tenantId && r.branchId === branchId && r.productId === productId,
        );
        return row ? { ...row } : null;
      },
      upsert: async ({ where, update, create }: any) => {
        const { tenantId, branchId, productId } = where.tenantId_branchId_productId;
        const existing = state.productBranches.find(
          (r) =>
            r.tenantId === tenantId && r.branchId === branchId && r.productId === productId,
        );
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        const row = {
          id: `pb-${state.productBranches.length + 1}`,
          ...create,
        };
        state.productBranches.push(row);
        return { ...row };
      },
    },
    priceHistory: {
      create: async ({ data }: any) => {
        const row = { id: `ph-${state.priceHistories.length + 1}`, ...data };
        state.priceHistories.push(row);
        return row;
      },
    },
    unitConversion: {
      findFirst: async ({ where }: any) => {
        const row = state.conversions.find((r) => matches(r, where));
        return row ? { ...row } : null;
      },
      createMany: async ({ data }: any) => {
        for (const d of data) {
          state.conversions.push({
            deletedAt: null,
            id: `conv-${state.conversions.length + 1}`,
            ...d,
          });
        }
        return { count: data.length };
      },
      updateMany: async ({ where, data }: any) => {
        const rows = state.conversions.filter((r) => matches(r, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
    priceTier: {
      deleteMany: async ({ where }: any) => {
        const before = state.tiers.length;
        state.tiers = state.tiers.filter((t) => !matches(t, where));
        return { count: before - state.tiers.length };
      },
      updateMany: async ({ where, data }: any) => {
        const rows = state.tiers.filter((t) => matches(t, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
      createMany: async ({ data }: any) => {
        for (const d of data) {
          state.tiers.push({ id: `tier-${state.tiers.length + 1}`, ...d });
        }
        return { count: data.length };
      },
      create: async ({ data }: any) => {
        const row = { id: `tier-${state.tiers.length + 1}`, ...data };
        state.tiers.push(row);
        return row;
      },
    },
    inventoryBatch: {
      aggregate: async () => ({ _sum: { currentQty: 0 } }),
    },
    device: {
      findFirst: async () => ({ id: 'device-1' }),
    },
    category: {
      count: async () => 1,
      upsert: async ({ create }: any) => ({ id: 'cat-1', ...create }),
    },
    brand: {
      count: async () => 1,
      upsert: async ({ create }: any) => ({ id: 'brand-1', ...create }),
    },
    unit: {
      count: async ({ where }: any) => where?.id?.in?.length ?? 1,
      upsert: async ({ create }: any) => ({ id: `unit-${create.code}` }),
    },
    $transaction: async (fn: any) => {
      const snapshot = JSON.stringify({
        products: state.products,
        conversions: state.conversions,
        tiers: state.tiers,
        productBranches: state.productBranches,
        priceHistories: state.priceHistories,
      });
      try {
        return await fn(prisma);
      } catch (err) {
        const restored = JSON.parse(snapshot);
        state.products = restored.products;
        state.conversions = restored.conversions;
        state.tiers = restored.tiers;
        state.productBranches = restored.productBranches;
        state.priceHistories = restored.priceHistories;
        throw err;
      }
    },
  };

  return { state, prisma };
});

vi.mock('@/core/db/prisma', () => ({ prisma: h.prisma }));

// The route guard verifies the token and compares it with the headers.
// The tenant is the token; branch/device are fixed. This keeps the tests on
// the real guard without shipping a JWT secret to the test suite.
vi.mock('@/core/auth', () => ({
  verifyJWT: async (token: string) => ({
    tenantId: token,
    branchId: 'branch-1',
    deviceId: 'device-1',
    role: 'admin',
  }),
}));

import { NextRequest } from 'next/server';
import { GET as getProduct, PATCH as patchProduct } from '@/app/api/products/[id]/route';
import { POST as reactivateProduct } from '@/app/api/products/[id]/reactivate/route';
import { POST as createProduct } from '@/app/api/products/route';
import { POST as importProducts } from '@/app/api/products/import/route';
const TENANT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const UNIT_A = '11111111-1111-4111-8111-111111111111';
const UNIT_B = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';

const basePayload = {
  itemType: 'INV',
  sku: 'SKU-001',
  name: 'Produk Contoh',
  categoryId: null,
  brandId: null,
  rack: null,
  note: null,
  baseUnitId: UNIT_A,
  baseCost: 5000,
  baseBarcode: null,
  conversions: [],
  priceScheme: 'SINGLE',
  basePrice: 7500,
  priceTiers: [],
};

const AUTH_HEADERS = {
  authorization: `Bearer ${TENANT}`,
  'x-tenant-id': TENANT,
  'x-branch-id': 'branch-1',
  'x-device-id': 'device-1',
  'x-user-role': 'admin',
};

function jsonRequest(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { ...AUTH_HEADERS, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  h.state.products = [];
  h.state.conversions = [];
  h.state.tiers = [];
  h.state.productBranches = [];
  h.state.priceHistories = [];
  h.state.failOn.clear();
});

describe('GET /api/products/[id]', () => {
  it('returns 404 for a soft-deleted product', async () => {
    h.state.products.push({
      id: PRODUCT_ID,
      tenantId: TENANT,
      sku: 'SKU-001',
      itemType: 'INV',
      deletedAt: new Date(),
    });

    const res = await getProduct(
      jsonRequest(`http://localhost/api/products/${PRODUCT_ID}`, 'GET'),
      { params: Promise.resolve({ id: PRODUCT_ID }) },
    );

    expect(res.status).toBe(404);
  });

  it('returns 200 with conversions and priceTiers for an active product', async () => {
    h.state.products.push({
      id: PRODUCT_ID,
      tenantId: TENANT,
      sku: 'SKU-001',
      itemType: 'INV',
      deletedAt: null,
    });
    h.state.conversions.push({
      id: 'conv-1',
      productId: PRODUCT_ID,
      unitId: UNIT_B,
      conversionFactor: 12,
      deletedAt: null,
    });
    h.state.tiers.push({
      id: 'tier-1',
      productId: PRODUCT_ID,
      unitId: UNIT_B,
      priceScheme: 'BY_UNIT',
      price: 90000,
    });

    const res = await getProduct(
      jsonRequest(`http://localhost/api/products/${PRODUCT_ID}`, 'GET'),
      { params: Promise.resolve({ id: PRODUCT_ID }) },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unitConversions).toHaveLength(1);
    expect(body.priceTiers).toHaveLength(1);
  });
});

describe('POST /api/products', () => {
  it('rejects a missing itemType with 400', async () => {
    const { itemType: _omit, ...payload } = basePayload;
    const res = await createProduct(jsonRequest('http://localhost/api/products', 'POST', payload));
    expect(res.status).toBe(400);
  });

  it('returns 409 DUPLICATE_SKU when the SKU already exists', async () => {
    h.state.products.push({ id: 'p-existing', tenantId: TENANT, sku: 'SKU-001', deletedAt: null });

    const res = await createProduct(
      jsonRequest('http://localhost/api/products', 'POST', basePayload),
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ field: 'sku', code: 'DUPLICATE_SKU' });
  });

  it('returns 409 SKU_INACTIVE when the SKU belongs to a soft-deleted product', async () => {
    h.state.products.push({
      id: 'p-inactive',
      tenantId: TENANT,
      sku: 'SKU-001',
      deletedAt: new Date(),
    });

    const res = await createProduct(
      jsonRequest('http://localhost/api/products', 'POST', basePayload),
    );
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body).toMatchObject({ field: 'sku', code: 'SKU_INACTIVE', productId: 'p-inactive' });
  });

  it('returns 409 when two conversion rows use the same unit', async () => {
    const res = await createProduct(
      jsonRequest('http://localhost/api/products', 'POST', {
        ...basePayload,
        conversions: [
          { unitId: UNIT_B, conversionFactor: 12, barcode: null, unitCost: 60000 },
          { unitId: UNIT_B, conversionFactor: 24, barcode: null, unitCost: 120000 },
        ],
      }),
    );

    expect(res.status).toBe(409);
    expect(h.state.conversions).toHaveLength(0);
  });

  it('returns 409 DUPLICATE_BARCODE when the barcode belongs to another product', async () => {
    h.state.products.push({
      id: 'p-existing',
      tenantId: TENANT,
      sku: 'SKU-OTHER',
      baseBarcode: '8991234567890',
      deletedAt: null,
    });

    const res = await createProduct(
      jsonRequest('http://localhost/api/products', 'POST', {
        ...basePayload,
        baseBarcode: '8991234567890',
      }),
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ field: 'barcode', code: 'DUPLICATE_BARCODE' });
  });
  it('records initial price history when basePrice is positive', async () => {
    const res = await createProduct(
      jsonRequest('http://localhost/api/products', 'POST', basePayload),
    );
    expect(res.status).toBe(201);
    expect(h.state.priceHistories).toHaveLength(1);
    expect(h.state.priceHistories[0]).toMatchObject({
      oldPrice: 0,
      newPrice: 7500,
      source: 'create',
    });
  });
});

describe('PATCH /api/products/[id]', () => {
  it('replaces all price tiers when the scheme changes', async () => {
    h.state.products.push({
      id: PRODUCT_ID,
      tenantId: TENANT,
      sku: 'SKU-001',
      itemType: 'INV',
      baseUnitId: UNIT_A,
      priceScheme: 'BY_QTY',
      deletedAt: null,
    });
    h.state.tiers.push({
      id: 'tier-old',
      productId: PRODUCT_ID,
      branchId: 'branch-1',
      unitId: UNIT_A,
      priceScheme: 'BY_QTY',
      qtyFrom: 1,
      qtyTo: 10,
      price: 7000,
    });
    h.state.tiers.push({
      id: 'tier-other-branch',
      productId: PRODUCT_ID,
      branchId: 'branch-2',
      unitId: UNIT_A,
      priceScheme: 'BY_QTY',
      qtyFrom: 1,
      qtyTo: 10,
      price: 8000,
    });

    const res = await patchProduct(
      jsonRequest(`http://localhost/api/products/${PRODUCT_ID}`, 'PATCH', {
        ...basePayload,
        conversions: [{ unitId: UNIT_B, conversionFactor: 12, barcode: null, unitCost: 90000 }],
        priceScheme: 'BY_UNIT',
        priceTiers: [{ unitId: UNIT_B, price: 9000 }],
      }),
      { params: Promise.resolve({ id: PRODUCT_ID }) },
    );

    expect(res.status).toBe(200);
    const activeTiers = h.state.tiers.filter((t) => !t.deletedAt);
    expect(activeTiers).toHaveLength(2);
    expect(activeTiers.find((t) => t.branchId === 'branch-1')).toMatchObject({
      productId: PRODUCT_ID,
      unitId: UNIT_B,
      priceScheme: 'BY_UNIT',
      price: 9000,
    });
    expect(activeTiers.find((t) => t.branchId === 'branch-2')).toBeDefined();
    expect(h.state.productBranches).toHaveLength(1);
    expect(h.state.productBranches[0]).toMatchObject({
      productId: PRODUCT_ID,
      branchId: 'branch-1',
      baseCost: 5000,
      basePrice: 7500,
    });
  });

  it('records edit price history and skips no-op edits', async () => {
    h.state.products.push({
      id: PRODUCT_ID,
      tenantId: TENANT,
      sku: 'SKU-001',
      itemType: 'INV',
      baseUnitId: UNIT_A,
      basePrice: 5000,
      defaultPrice: 5000,
      deletedAt: null,
    });
    h.state.productBranches.push({
      id: 'pb-1',
      tenantId: TENANT,
      branchId: 'branch-1',
      productId: PRODUCT_ID,
      baseCost: 5000,
      basePrice: 5000,
      priceScheme: 'SINGLE',
      margin: 0,
      autoUpdatePrice: false,
    });

    const patch = () =>
      patchProduct(
        jsonRequest(`http://localhost/api/products/${PRODUCT_ID}`, 'PATCH', basePayload),
        { params: Promise.resolve({ id: PRODUCT_ID }) },
      );

    expect((await patch()).status).toBe(200);
    expect(h.state.priceHistories).toHaveLength(1);
    expect(h.state.priceHistories[0]).toMatchObject({
      oldPrice: 5000,
      newPrice: 7500,
      source: 'edit',
    });

    expect((await patch()).status).toBe(200);
    expect(h.state.priceHistories).toHaveLength(1);
  });

  it('falls back to legacy defaultPrice when branch basePrice is 0', async () => {
    h.state.products.push({
      id: PRODUCT_ID,
      tenantId: TENANT,
      sku: 'SKU-001',
      itemType: 'INV',
      baseUnitId: UNIT_A,
      basePrice: 0,
      defaultPrice: 9000,
      deletedAt: null,
    });
    h.state.productBranches.push({
      id: 'pb-1',
      tenantId: TENANT,
      branchId: 'branch-1',
      productId: PRODUCT_ID,
      baseCost: 5000,
      basePrice: 0,
      priceScheme: 'SINGLE',
      margin: 0,
      autoUpdatePrice: false,
    });

    const res = await patchProduct(
      jsonRequest(`http://localhost/api/products/${PRODUCT_ID}`, 'PATCH', basePayload),
      { params: Promise.resolve({ id: PRODUCT_ID }) },
    );
    expect(res.status).toBe(200);
    expect(h.state.priceHistories[0]).toMatchObject({ oldPrice: 9000, newPrice: 7500 });
  });

  it('returns 409 SKU_INACTIVE when renaming to a soft-deleted product SKU', async () => {
    h.state.products.push(
      { id: PRODUCT_ID, tenantId: TENANT, sku: 'SKU-OLD', itemType: 'INV', baseUnitId: UNIT_A, deletedAt: null },
      { id: 'p-inactive', tenantId: TENANT, sku: 'SKU-NEW', deletedAt: new Date() },
    );

    const res = await patchProduct(
      jsonRequest(`http://localhost/api/products/${PRODUCT_ID}`, 'PATCH', {
        ...basePayload,
        sku: 'SKU-NEW',
      }),
      { params: Promise.resolve({ id: PRODUCT_ID }) },
    );
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body).toMatchObject({ field: 'sku', code: 'SKU_INACTIVE', productId: 'p-inactive' });
  });
});

describe('POST /api/products/[id]/reactivate', () => {
  it('reactivates a soft-deleted product', async () => {
    h.state.products.push({
      id: PRODUCT_ID,
      tenantId: TENANT,
      sku: 'SKU-001',
      baseBarcode: null,
      deletedAt: new Date(),
    });

    const res = await reactivateProduct(
      jsonRequest(`http://localhost/api/products/${PRODUCT_ID}/reactivate`, 'POST'),
      { params: Promise.resolve({ id: PRODUCT_ID }) },
    );

    expect(res.status).toBe(200);
    expect(h.state.products[0].deletedAt).toBeNull();
  });

  it('returns 409 when another active product uses the same SKU', async () => {
    h.state.products.push(
      {
        id: PRODUCT_ID,
        tenantId: TENANT,
        sku: 'SKU-001',
        baseBarcode: null,
        deletedAt: new Date(),
      },
      { id: 'p-active', tenantId: TENANT, sku: 'SKU-001', deletedAt: null },
    );

    const res = await reactivateProduct(
      jsonRequest(`http://localhost/api/products/${PRODUCT_ID}/reactivate`, 'POST'),
      { params: Promise.resolve({ id: PRODUCT_ID }) },
    );

    expect(res.status).toBe(409);
    expect(h.state.products[0].deletedAt).not.toBeNull();
  });
});

describe('POST /api/products/import', () => {
  function buildWorkbookBuffer() {
    const sheet = XLSX.utils.json_to_sheet([
      {
        'Kode Item': 'IMP-1',
        Barcode: '',
        'Nama Item': 'Produk Import',
        Jenis: '',
        Merek: '',
        Rak: '',
        'Tipe Item': 'INV',
        Konversi: 1,
        Satuan: 'pcs',
        'Harga Pokok': 1000,
        'Harga Jual': 2000,
        Keterangan: '',
      },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  function importRequest(buffer: Buffer) {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(buffer)], 'produk.xlsx'));
    return new NextRequest('http://localhost/api/products/import', {
      method: 'POST',
      headers: AUTH_HEADERS,
      body: form,
    });
  }

  it('rolls back the whole batch when a write fails mid-import', async () => {
    h.state.failOn.add('product.create');

    const res = await importProducts(importRequest(buildWorkbookBuffer()));

    expect(res.status).toBe(500);
    expect(h.state.products).toHaveLength(0);
    expect(h.state.conversions).toHaveLength(0);
    expect(h.state.tiers).toHaveLength(0);
  });

  it('rejects a non-.xlsx upload with 400', async () => {
    const form = new FormData();
    form.append('file', new File(['a,b\n1,2'], 'produk.csv'));
    const res = await importProducts(
      new NextRequest('http://localhost/api/products/import', {
        method: 'POST',
        headers: AUTH_HEADERS,
        body: form,
      }),
    );
    expect(res.status).toBe(400);
  });
});
