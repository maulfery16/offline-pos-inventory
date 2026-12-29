/**
 * DB-backed tests for per-branch quick products: auto-shift ordering and POS
 * catalog quick mode.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { applyBranchQuickOrder } from '@/features/products/quickOrder';
import { GET as catalogGet } from '../catalog/route';
import {
  DELETE as deleteProduct,
  GET as getProduct,
  PATCH as patchProduct,
} from '../../products/[id]/route';
import { GET as listProducts, POST as createProduct } from '../../products/route';

const run = process.env.RUN_DB_TESTS === '1';
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const suffix = Date.now().toString(36).toUpperCase();

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

describe.skipIf(!run)('branch quick products integration', () => {
  let tenantId = '';
  let branch1Id = '';
  let branch2Id = '';
  let deviceId = '';
  let productA = '';
  let productB = '';
  let productC = '';
  let productD = '';
  let unitId = '';
  let token = '';
  let branch2Token = '';

  const ordersFor = async (branchId: string) => {
    const rows = await prisma.productBranch.findMany({
      where: { tenantId, branchId },
      orderBy: [{ quickOrder: 'asc' }, { productId: 'asc' }],
      select: { productId: true, quickOrder: true },
    });
    return rows.map((row) => [row.productId, row.quickOrder] as const);
  };

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Quick Test ${suffix}`, code: `QT${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch1 = await prisma.branch.create({
      data: { tenantId, code: `Q1${suffix.slice(-8)}`, name: 'Quick Branch 1' },
    });
    branch1Id = branch1.id;
    const branch2 = await prisma.branch.create({
      data: { tenantId, code: `Q2${suffix.slice(-8)}`, name: 'Quick Branch 2' },
    });
    branch2Id = branch2.id;
    const unit = await prisma.unit.create({
      data: { tenantId, code: `PCS${suffix.slice(-5)}`, name: 'Pcs' },
    });
    unitId = unit.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId: branch1Id, name: 'Quick Device' },
    });
    deviceId = device.id;
    token = await signToken({
      tenantId,
      branchId: branch1Id,
      deviceId: device.id,
      role: 'admin',
    });
    branch2Token = await signToken({
      tenantId,
      branchId: branch2Id,
      deviceId: device.id,
      role: 'admin',
    });

    const makeProduct = (letter: string, name: string) =>
      prisma.product.create({
        data: {
          tenantId,
          sku: `Q-${letter}-${suffix}`,
          name,
          itemType: 'INV',
          defaultPrice: 1000,
          basePrice: 1000,
          baseCost: 500,
          baseUnitId: unit.id,
        },
      });
    const a = await makeProduct('A', 'Q Product A');
    const b = await makeProduct('B', 'Q Product B');
    const c = await makeProduct('C', 'Q Product C');
    const d = await makeProduct('D', 'Q Product D');
    productA = a.id;
    productB = b.id;
    productC = c.id;
    productD = d.id;

    await prisma.productBranch.createMany({
      data: [
        { tenantId, branchId: branch1Id, productId: a.id, quickOrder: 1 },
        { tenantId, branchId: branch1Id, productId: b.id, quickOrder: 2 },
        { tenantId, branchId: branch1Id, productId: c.id, quickOrder: 3 },
        { tenantId, branchId: branch1Id, productId: d.id },
        { tenantId, branchId: branch2Id, productId: a.id, quickOrder: 1 },
        { tenantId, branchId: branch2Id, productId: b.id, quickOrder: 5 },
      ],
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.productBranch.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.unit.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => {});
  });

  const apply = (productId: string, quickOrder: number | null, branchId = branch1Id) =>
    prisma.$transaction((tx) =>
      applyBranchQuickOrder(tx, { tenantId, branchId, productId, quickOrder }),
    );

  it('auto-inserts new order, shifts others, and handles moves up/down', async () => {
    await apply(productC, 1);
    expect(await ordersFor(branch1Id)).toEqual([
      [productC, 1],
      [productA, 2],
      [productB, 3],
      [productD, null],
    ]);

    // Moving C later frees slot 1 and shifts rows at/after 2 up; gaps stay.
    await apply(productC, 2);
    expect(await ordersFor(branch1Id)).toEqual([
      [productC, 2],
      [productA, 3],
      [productB, 4],
      [productD, null],
    ]);

    // No-op when the same order is saved again.
    await apply(productC, 2);
    expect(await ordersFor(branch1Id)).toEqual([
      [productC, 2],
      [productA, 3],
      [productB, 4],
      [productD, null],
    ]);

    // Inserting a previously non-quick product shifts existing slots.
    await apply(productD, 2);
    expect(await ordersFor(branch1Id)).toEqual([
      [productD, 2],
      [productC, 3],
      [productA, 4],
      [productB, 5],
    ]);

    // Clearing removes only this product and keeps the other branch untouched.
    await apply(productD, null);
    expect((await ordersFor(branch1Id)).find(([id]) => id === productD)).toEqual([
      productD,
      null,
    ]);
    expect(await ordersFor(branch2Id)).toEqual([
      [productA, 1],
      [productB, 5],
    ]);
  });

  it('serves quick mode in catalog ordered by quickOrder with branch isolation and pagination', async () => {
    await prisma.productBranch.updateMany({
      where: { tenantId, branchId: branch1Id },
      data: { quickOrder: null },
    });
    await prisma.productBranch.updateMany({
      where: { tenantId, branchId: branch1Id, productId: productB },
      data: { quickOrder: 1 },
    });
    await prisma.productBranch.updateMany({
      where: { tenantId, branchId: branch1Id, productId: productA },
      data: { quickOrder: 2 },
    });
    await prisma.productBranch.updateMany({
      where: { tenantId, branchId: branch1Id, productId: productC },
      data: { quickOrder: 3 },
    });

    const get = (query: string, branchId = branch1Id) =>
      catalogGet(
        new NextRequest(`http://localhost/api/pos/catalog?${query}`, {
          headers: {
            Authorization: `Bearer ${branchId === branch1Id ? token : branch2Token}`,
            'x-tenant-id': tenantId,
            'x-branch-id': branchId,
            'x-device-id': deviceId,
          },
        }),
      );

    const quick = await (await get('quick=1&limit=10')).json();
    expect(quick.products.map((p: { id: string }) => p.id)).toEqual([
      productB,
      productA,
      productC,
    ]);
    expect(quick.pagination).toMatchObject({ total: 3 });
    expect(quick.batches).toEqual([]);
    expect(quick.units.length).toBeGreaterThan(0);

    const paged = await (await get('quick=1&page=2&limit=1')).json();
    expect(paged.products.map((p: { id: string }) => p.id)).toEqual([productA]);
    expect(paged.pagination).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 });

    const search = await (await get('quick=1&q=Product%20C')).json();
    expect(search.products.map((p: { id: string }) => p.id)).toEqual([productC]);

    // Exact code lookup still finds non-quick products.
    const nonQuickBySku = await (await get(`code=Q-D-${suffix}`)).json();
    expect(nonQuickBySku.products.map((p: { id: string }) => p.id)).toEqual([productD]);

    // Branch 2 only has its own quick rows (A=1, B=5) and never sees branch 1's C.
    const branch2 = await (await get('quick=1&limit=10', branch2Id)).json();
    expect(branch2.products.map((p: { id: string }) => p.id)).toEqual([productA, productB]);
  });

  it('saves, shifts, preserves, and clears quickOrder through product APIs', async () => {
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      'x-branch-id': branch1Id,
      'x-device-id': deviceId,
    };
    const basePayload = {
      itemType: 'INV',
      trackExpiry: false,
      sku: `Q-PATCH-${suffix}`,
      name: 'Q Patch Product D',
      categoryId: null,
      brandId: null,
      rack: null,
      reorderPoint: 0,
      note: null,
      baseUnitId: unitId,
      baseCost: 500,
      baseBarcode: null,
      conversions: [],
      priceScheme: 'SINGLE',
      basePrice: 1000,
      margin: 0,
      autoUpdatePrice: false,
      priceTiers: [],
    };
    const updateD = (extra: Record<string, unknown>) =>
      patchProduct(
        new NextRequest(`http://localhost/api/products/${productD}`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({
            ...basePayload,
            sku: `Q-D-${suffix}`,
            name: 'Q Product D',
            ...extra,
          }),
        }),
        { params: Promise.resolve({ id: productD }) },
      );

    // Current branch1 orders: B=1, A=2, C=3; D is not quick yet.
    const moved = await updateD({ quickOrder: 2 });
    expect(moved.status).toBe(200);
    expect(await ordersFor(branch1Id)).toEqual([
      [productB, 1],
      [productD, 2],
      [productA, 3],
      [productC, 4],
    ]);

    const detail = await (
      await getProduct(
        new NextRequest(`http://localhost/api/products/${productD}`, {
          headers: authHeaders,
        }),
        { params: Promise.resolve({ id: productD }) },
      )
    ).json();
    expect(detail.quickOrder).toBe(2);

    const listRes = await listProducts(
      new NextRequest('http://localhost/api/products?limit=100', { headers: authHeaders }),
    );
    const listJson = await listRes.json();
    const listRow = listJson.data.find((row: { id: string }) => row.id === productD);
    expect(listRow?.quickOrder).toBe(2);

    // PATCH without quickOrder must preserve the current order.
    const preserved = await updateD({ basePrice: 1500 });
    expect(preserved.status).toBe(200);
    const afterPreserve = await prisma.productBranch.findUnique({
      where: {
        tenantId_branchId_productId: { tenantId, branchId: branch1Id, productId: productD },
      },
      select: { quickOrder: true },
    });
    expect(afterPreserve?.quickOrder).toBe(2);

    const createdRes = await createProduct(
      new NextRequest('http://localhost/api/products', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          ...basePayload,
          sku: `Q-E-${suffix}`,
          name: 'Q Product E',
          quickOrder: 1,
        }),
      }),
    );
    expect(createdRes.status).toBe(201);
    const created = await createdRes.json();
    expect(await ordersFor(branch1Id)).toEqual([
      [created.id, 1],
      [productB, 2],
      [productD, 3],
      [productA, 4],
      [productC, 5],
    ]);

    const cleared = await updateD({ quickOrder: null });
    expect(cleared.status).toBe(200);
    const clearedRow = await prisma.productBranch.findUnique({
      where: {
        tenantId_branchId_productId: { tenantId, branchId: branch1Id, productId: productD },
      },
      select: { quickOrder: true },
    });
    expect(clearedRow?.quickOrder).toBeNull();

    await prisma.productBranch.deleteMany({ where: { productId: created.id } });
    await prisma.product.delete({ where: { id: created.id } });
  });

  it('clears quickOrder rows when a product is soft-deleted', async () => {
    const res = await deleteProduct(
      new NextRequest(`http://localhost/api/products/${productB}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-tenant-id': tenantId,
          'x-branch-id': branch1Id,
          'x-device-id': deviceId,
        },
      }),
      { params: Promise.resolve({ id: productB }) },
    );
    expect(res.status).toBe(200);
    const rows = await prisma.productBranch.findMany({
      where: { tenantId, productId: productB },
      select: { quickOrder: true },
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.quickOrder === null)).toBe(true);
  });
});
