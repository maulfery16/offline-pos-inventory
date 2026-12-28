import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as stockGet } from '../stock/route';
import { GET as stockListGet } from '../stock-list/route';
import { GET as batchesGet } from '../batches/route';
import { GET as productsGet } from '../products/route';
import { GET as movementsGet } from '../movements/route';
import { GET as summaryGet } from '../summary/route';
import { GET as reportGet } from '../../reports/inventory/route';
import { GET as expiryGet } from '../expiry/route';

const run = process.env.RUN_DB_TESTS === '1';
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

function headersFor(ctx: { tenantId: string; branchId: string; deviceId: string }, token: string) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'x-tenant-id': ctx.tenantId,
    'x-branch-id': ctx.branchId,
    'x-device-id': ctx.deviceId,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe.skipIf(!(run && !!process.env.JWT_SECRET))('inventory stock read models integration', () => {
  const suffix = Date.now().toString(36).toUpperCase();
  let tenantId = '';
  let branchId = '';
  let otherBranchId = '';
  let emptyBranchId = '';
  let deviceId = '';
  let token = '';
  let adminToken = '';
  let emptyBranchToken = '';
  let productLowId = '';
  let productOkId = '';
  let productDeletedId = '';

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Stock Test ${suffix}`, code: `ST${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch = await prisma.branch.create({
      data: { tenantId, code: `S1${suffix.slice(-8)}`, name: 'Stock Branch' },
    });
    branchId = branch.id;
    const otherBranch = await prisma.branch.create({
      data: { tenantId, code: `S2${suffix.slice(-8)}`, name: 'Other Branch' },
    });
    otherBranchId = otherBranch.id;
    const emptyBranch = await prisma.branch.create({
      data: { tenantId, code: `S3${suffix.slice(-8)}`, name: 'Empty Branch' },
    });
    emptyBranchId = emptyBranch.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId, name: 'Stock Device' },
    });
    deviceId = device.id;
    token = await signToken({
      tenantId,
      branchId,
      deviceId,
      role: 'kasir',
    });
    adminToken = await signToken({
      tenantId,
      branchId,
      deviceId,
      role: 'admin',
    });
    emptyBranchToken = await signToken({
      tenantId,
      branchId: emptyBranchId,
      deviceId,
      role: 'kasir',
    });

    const baseUnit = await prisma.unit.create({
      data: { tenantId, code: `PCS${suffix.slice(-6)}`, name: 'Pcs' },
    });
    const boxUnit = await prisma.unit.create({
      data: { tenantId, code: `BOX${suffix.slice(-6)}`, name: 'Box' },
    });
    const low = await prisma.product.create({
      data: {
        tenantId,
        sku: `LOW-${suffix}`,
        name: 'Low Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        baseCost: 500,
        reorderPoint: 5,
        baseUnitId: baseUnit.id,
      },
    });
    productLowId = low.id;
    const ok = await prisma.product.create({
      data: {
        tenantId,
        sku: `OK-${suffix}`,
        name: 'Ok Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        baseCost: 500,
        reorderPoint: 0,
      },
    });
    productOkId = ok.id;
    const deleted = await prisma.product.create({
      data: {
        tenantId,
        sku: `DEL-${suffix}`,
        name: 'Deleted Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        deletedAt: new Date(),
      },
    });
    productDeletedId = deleted.id;

    await prisma.unitConversion.create({
      data: {
        tenantId,
        productId: low.id,
        unitId: boxUnit.id,
        conversionFactor: 12,
        unitCost: 6000,
      },
    });
    const now = Date.now();
    await prisma.inventoryBatch.createMany({
      data: [
        {
          tenantId,
          branchId,
          productId: low.id,
          batchNumber: 'LOW-VALID',
          receivedDate: new Date(),
          expiryDate: new Date(now + 10 * DAY_MS),
          unitCost: 500,
          initialQty: 4,
          currentQty: 4,
        },
        {
          tenantId,
          branchId,
          productId: low.id,
          batchNumber: 'LOW-BLOCKED',
          receivedDate: new Date(),
          expiryDate: null,
          unitCost: 500,
          initialQty: 100,
          currentQty: 100,
          isBlocked: true,
        },
        {
          tenantId,
          branchId,
          productId: ok.id,
          batchNumber: 'OK-VALID',
          receivedDate: new Date(),
          expiryDate: new Date(now + 40 * DAY_MS),
          unitCost: 500,
          initialQty: 10,
          currentQty: 10,
        },
        {
          tenantId,
          branchId: otherBranchId,
          productId: low.id,
          batchNumber: 'OTHER-BRANCH',
          receivedDate: new Date(),
          expiryDate: null,
          unitCost: 500,
          initialQty: 100,
          currentQty: 100,
        },
        {
          tenantId,
          branchId,
          productId: deleted.id,
          batchNumber: 'DELETED-PRODUCT',
          receivedDate: new Date(),
          expiryDate: null,
          unitCost: 500,
          initialQty: 1,
          currentQty: 1,
        },
        {
          tenantId,
          branchId,
          productId: low.id,
          batchNumber: 'LOW-EMPTY',
          receivedDate: new Date(),
          expiryDate: new Date(now + 5 * DAY_MS),
          unitCost: 500,
          initialQty: 5,
          currentQty: 0,
        },
        {
          tenantId,
          branchId,
          productId: low.id,
          batchNumber: 'ZERO-BLOCKED',
          receivedDate: new Date(),
          expiryDate: null,
          unitCost: 500,
          initialQty: 1,
          currentQty: 0,
          isBlocked: true,
        },
      ],
    });

    const saleTime = new Date();
    const inTime = new Date(saleTime.getTime() - 1000);
    await prisma.stockMovement.createMany({
      data: [
        {
          tenantId,
          branchId,
          productId: low.id,
          type: 'in',
          qtyDelta: 4,
          unitCost: 500,
          createdAt: inTime,
          postedAt: inTime,
        },
        {
          tenantId,
          branchId,
          productId: low.id,
          type: 'sale',
          qtyDelta: -1,
          unitCost: 500,
          createdAt: saleTime,
          postedAt: saleTime,
        },
      ],
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.stockMovement.deleteMany({ where: { tenantId } });
    await prisma.inventoryBatch.deleteMany({ where: { tenantId } });
    await prisma.unitConversion.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.unit.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => {});
  });

  it('stock returns tenant/branch scoped active data and matching summary', async () => {
    const res = await stockGet(
      new NextRequest('http://localhost/api/inventory/stock', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);

    const productIds = json.products.map((p: { id: string }) => p.id);
    expect(productIds).toContain(productLowId);
    expect(productIds).toContain(productOkId);
    expect(productIds).not.toContain(productDeletedId);

    const batchNumbers = json.batches.map((b: { batchNumber: string }) => b.batchNumber);
    expect(batchNumbers).toContain('LOW-VALID');
    expect(batchNumbers).toContain('LOW-BLOCKED');
    expect(batchNumbers).toContain('OK-VALID');
    expect(batchNumbers).not.toContain('OTHER-BRANCH');
    expect(batchNumbers).not.toContain('DELETED-PRODUCT');
    expect(json.units).toHaveLength(2);
    expect(json.unitConversions).toHaveLength(1);
    expect(json.summary).toEqual({ lowStockCount: 1, expiringCount: 1 });
  });

  it('paginated stock list returns filtered rows and summary', async () => {
    const res = await stockListGet(
      new NextRequest('http://localhost/api/inventory/stock-list?page=1&limit=1', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(json.pagination).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(json.summary).toMatchObject({
      totalProducts: 2,
      lowCount: 1,
      expiryCount: 1,
      activeBatchCount: 3,
    });

    const lowRes = await stockListGet(
      new NextRequest('http://localhost/api/inventory/stock-list?filter=low&limit=10', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const lowJson = await lowRes.json();
    expect(lowJson.data.map((row: { id: string }) => row.id)).toEqual([productLowId]);

    const emptyRes = await stockListGet(
      new NextRequest('http://localhost/api/inventory/stock-list?page=1&limit=10', {
        headers: headersFor({ tenantId, branchId: emptyBranchId, deviceId }, emptyBranchToken),
      }),
    );
    const emptyJson = await emptyRes.json();
    expect(emptyRes.status, JSON.stringify(emptyJson)).toBe(200);
    expect(emptyJson.data).toEqual([]);
    expect(emptyJson.pagination.total).toBe(0);
    expect(emptyJson.summary).toMatchObject({
      totalProducts: 0,
      lowCount: 0,
      expiryCount: 0,
      activeBatchCount: 0,
    });
    expect(emptyJson.lowStockItems).toEqual([]);
  });

  it('paginated batch rows support search and branch-scoped empty-product rows', async () => {
    const res = await batchesGet(
      new NextRequest('http://localhost/api/inventory/batches?positiveOnly=1&limit=10', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);
    expect(json.data.map((row: { batchNumber: string }) => row.batchNumber)).toContain('LOW-VALID');
    expect(json.pagination.total).toBeGreaterThanOrEqual(3);

    const branchOnly = await prisma.product.create({
      data: {
        tenantId,
        sku: `BRONLY-${suffix}`,
        name: 'Branch Only Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        rack: 'R1',
      },
    });
    const otherOnly = await prisma.product.create({
      data: {
        tenantId,
        sku: `BR2ONLY-${suffix}`,
        name: 'Other Branch Only Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        rack: 'R9',
      },
    });
    await prisma.productBranch.createMany({
      data: [
        { tenantId, branchId, productId: branchOnly.id },
        { tenantId, branchId: otherBranchId, productId: otherOnly.id },
      ],
    });
    try {
      const withEmpty = await batchesGet(
        new NextRequest('http://localhost/api/inventory/batches?includeEmpty=1&limit=10', {
          headers: headersFor({ tenantId, branchId, deviceId }, token),
        }),
      );
      const withEmptyJson = await withEmpty.json();
      expect(withEmpty.status, JSON.stringify(withEmptyJson)).toBe(200);
      expect(withEmptyJson.data.map((row: { productId: string }) => row.productId)).toContain(branchOnly.id);
      expect(withEmptyJson.data.map((row: { productId: string }) => row.productId)).not.toContain(otherOnly.id);
      expect(withEmptyJson.racks).toEqual(['R1']);

      const emptyBranchRes = await batchesGet(
        new NextRequest('http://localhost/api/inventory/batches?includeEmpty=1&limit=10', {
          headers: headersFor({ tenantId, branchId: emptyBranchId, deviceId }, emptyBranchToken),
        }),
      );
      const emptyBranchJson = await emptyBranchRes.json();
      expect(emptyBranchRes.status, JSON.stringify(emptyBranchJson)).toBe(200);
      expect(emptyBranchJson.data).toEqual([]);
      expect(emptyBranchJson.racks).toEqual([]);
    } finally {
      await prisma.productBranch.deleteMany({ where: { productId: { in: [branchOnly.id, otherOnly.id] } } });
      await prisma.product.deleteMany({ where: { id: { in: [branchOnly.id, otherOnly.id] } } });
    }

    const emptyRes = await batchesGet(
      new NextRequest('http://localhost/api/inventory/batches?includeEmpty=1&search=DELETED', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const emptyJson = await emptyRes.json();
    expect(emptyJson.data).toHaveLength(0);
  });

  it('lightweight product reference omits batches', async () => {
    const res = await productsGet(
      new NextRequest('http://localhost/api/inventory/products', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);
    expect(json.products).toHaveLength(2);
    expect(json.batches).toBeUndefined();
    expect(json.units).toHaveLength(2);
  });

  it('paginated movements keep running balance across pages', async () => {
    const res = await movementsGet(
      new NextRequest(`http://localhost/api/inventory/movements?productId=${productLowId}&page=1&limit=1`, {
        headers: headersFor({ tenantId, branchId, deviceId }, adminToken),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);
    expect(json.pagination).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(json.movements).toHaveLength(1);
    expect(json.movements[0].balance).toBe(3);
    expect(json.openingBalance).toBe(4);
  });

  it('paginated inventory report aggregates summary separately from rows', async () => {
    const date = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const res = await reportGet(
      new NextRequest(`http://localhost/api/reports/inventory?from=${date}&to=${date}&page=1&limit=1`, {
        headers: headersFor({ tenantId, branchId, deviceId }, adminToken),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);
    expect(json.rows).toHaveLength(1);
    expect(json.pagination).toMatchObject({ page: 1, limit: 1, total: 1, totalPages: 1 });
    expect(json.summary).toMatchObject({ productCount: 1, inQty: 4, outQty: 1 });
  });

  it('paginated expiry batches include bucket summary and blocked list', async () => {
    const res = await expiryGet(
      new NextRequest('http://localhost/api/inventory/expiry?page=1&limit=1&range=all&sort=fefo', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(json.pagination).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(json.summary.totalBatches).toBe(2);
    expect(json.blockedBatches).toHaveLength(1);
    expect(json.blockedPagination).toMatchObject({ page: 1, limit: 10, total: 1, totalPages: 1 });

    const blockedEmptyRes = await expiryGet(
      new NextRequest('http://localhost/api/inventory/expiry?blockedPage=2&blockedLimit=1', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const blockedEmptyJson = await blockedEmptyRes.json();
    expect(blockedEmptyJson.blockedBatches).toHaveLength(0);
    expect(blockedEmptyJson.blockedPagination).toMatchObject({ total: 1, totalPages: 1 });

    const nearRes = await expiryGet(
      new NextRequest('http://localhost/api/inventory/expiry?range=30&sort=fefo', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const nearJson = await nearRes.json();
    expect(nearJson.pagination.total).toBe(1);
  });

  it('summary endpoint matches stock summary', async () => {
    const res = await summaryGet(
      new NextRequest('http://localhost/api/inventory/summary', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual({ lowStockCount: 1, expiringCount: 1 });

    const emptyRes = await summaryGet(
      new NextRequest('http://localhost/api/inventory/summary', {
        headers: headersFor({ tenantId, branchId: emptyBranchId, deviceId }, emptyBranchToken),
      }),
    );
    expect(await emptyRes.json()).toEqual({ lowStockCount: 0, expiringCount: 0 });
  });
});
