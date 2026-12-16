import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as stockGet } from '../stock/route';
import { GET as summaryGet } from '../summary/route';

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
  let deviceId = '';
  let token = '';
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
      ],
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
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

  it('summary endpoint matches stock summary', async () => {
    const res = await summaryGet(
      new NextRequest('http://localhost/api/inventory/summary', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual({ lowStockCount: 1, expiringCount: 1 });
  });
});
