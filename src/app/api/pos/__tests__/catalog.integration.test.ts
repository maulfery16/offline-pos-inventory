import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as catalogGet } from '../catalog/route';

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

describe.skipIf(!(run && !!process.env.JWT_SECRET))('POS catalog integration', () => {
  const suffix = Date.now().toString(36).toUpperCase();
  let tenantId = '';
  let branchId = '';
  let otherBranchId = '';
  let deviceId = '';
  let token = '';
  let productId = '';
  let deletedProductId = '';
  let customerId = '';
  let deletedCustomerId = '';
  let groupId = '';
  let boxUnitId = '';

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Catalog Test ${suffix}`, code: `CT${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch = await prisma.branch.create({
      data: { tenantId, code: `C1${suffix.slice(-8)}`, name: 'Catalog Branch' },
    });
    branchId = branch.id;
    const otherBranch = await prisma.branch.create({
      data: { tenantId, code: `C2${suffix.slice(-8)}`, name: 'Other Branch' },
    });
    otherBranchId = otherBranch.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId, name: 'Catalog Device' },
    });
    deviceId = device.id;
    token = await signToken({ tenantId, branchId, deviceId, role: 'kasir' });

    const baseUnit = await prisma.unit.create({
      data: { tenantId, code: `PCS${suffix.slice(-6)}`, name: 'Pcs' },
    });
    const boxUnit = await prisma.unit.create({
      data: { tenantId, code: `BOX${suffix.slice(-6)}`, name: 'Box' },
    });
    boxUnitId = boxUnit.id;
    const group = await prisma.customerGroup.create({
      data: { tenantId, code: `G${suffix.slice(-8)}`, name: 'Gold', discount: 10, priceLevel: 1 },
    });
    groupId = group.id;
    const deletedGroup = await prisma.customerGroup.create({
      data: {
        tenantId,
        code: `D${suffix.slice(-8)}`,
        name: 'Deleted Group',
        discount: 5,
        priceLevel: 2,
        deletedAt: new Date(),
      },
    });
    const customer = await prisma.customer.create({
      data: {
        tenantId,
        code: `C${suffix.slice(-8)}`,
        name: 'Active Customer',
        phone: '081234567890',
        customerGroupId: group.id,
      },
    });
    customerId = customer.id;
    const deletedCustomer = await prisma.customer.create({
      data: {
        tenantId,
        code: `X${suffix.slice(-8)}`,
        name: 'Deleted Customer',
        phone: '081234567891',
        customerGroupId: group.id,
        deletedAt: new Date(),
      },
    });
    deletedCustomerId = deletedCustomer.id;

    const product = await prisma.product.create({
      data: {
        tenantId,
        sku: `CAT-${suffix}`,
        name: 'Catalog Product',
        itemType: 'INV',
        defaultPrice: 12000,
        basePrice: 12000,
        baseCost: 6000,
        baseUnitId: baseUnit.id,
      },
    });
    productId = product.id;
    const deletedProduct = await prisma.product.create({
      data: {
        tenantId,
        sku: `CATDEL-${suffix}`,
        name: 'Deleted Catalog Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        deletedAt: new Date(),
      },
    });
    deletedProductId = deletedProduct.id;
    await prisma.product.create({
      data: {
        tenantId,
        sku: `LEG-${suffix}`,
        name: 'Legacy Price Product',
        itemType: 'INV',
        defaultPrice: 9000,
        basePrice: 0,
        baseCost: 0,
      },
    });
    await prisma.unitConversion.create({
      data: {
        tenantId,
        productId: product.id,
        unitId: boxUnit.id,
        conversionFactor: 12,
        unitCost: 6000,
      },
    });
    await prisma.priceTier.create({
      data: {
        productId: product.id,
        unitId: boxUnit.id,
        priceScheme: 'BY_UNIT',
        price: 11000,
      },
    });
    await prisma.inventoryBatch.createMany({
      data: [
        {
          tenantId,
          branchId,
          productId: product.id,
          batchNumber: 'CAT-BATCH',
          receivedDate: new Date(),
          expiryDate: null,
          unitCost: 6000,
          initialQty: 10,
          currentQty: 10,
        },
        {
          tenantId,
          branchId: otherBranchId,
          productId: product.id,
          batchNumber: 'OTHER-BRANCH',
          receivedDate: new Date(),
          expiryDate: null,
          unitCost: 6000,
          initialQty: 10,
          currentQty: 10,
        },
        {
          tenantId,
          branchId,
          productId: deletedProduct.id,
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
          productId: product.id,
          batchNumber: 'CAT-EMPTY',
          receivedDate: new Date(),
          expiryDate: null,
          unitCost: 6000,
          initialQty: 5,
          currentQty: 0,
        },
      ],
    });
    // Keep deleted group referenced by no active customer; delete-customer group check not needed.
    void deletedGroup;
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.inventoryBatch.deleteMany({ where: { tenantId } });
    await prisma.priceTier.deleteMany({ where: { product: { tenantId } } });
    await prisma.unitConversion.deleteMany({ where: { tenantId } });
    await prisma.customer.deleteMany({ where: { tenantId } });
    await prisma.customerGroup.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.unit.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => {});
  });

  it('catalog returns active products with conversions and price tiers, branch batches, units, customers, and groups', async () => {
    const res = await catalogGet(
      new NextRequest('http://localhost/api/pos/catalog', {
        headers: headersFor({ tenantId, branchId, deviceId }, token),
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);

    const product = json.products.find((p: { id: string }) => p.id === productId);
    expect(product).toBeTruthy();
    expect(json.products.some((p: { id: string }) => p.id === deletedProductId)).toBe(false);
    expect(product.unitConversions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ unitId: boxUnitId, conversionFactor: 12 }),
      ]),
    );
    expect(product.priceTiers).toEqual(
      expect.arrayContaining([expect.objectContaining({ unitId: boxUnitId, price: 11000 })]),
    );

    const batchNumbers = json.batches.map((b: { batchNumber: string }) => b.batchNumber);
    expect(batchNumbers).toEqual(['CAT-BATCH']);
    expect(product.barcode).toBeNull();
    const legacyProduct = json.products.find(
      (p: { sku: string }) => p.sku === `LEG-${suffix}`,
    );
    expect(legacyProduct).toMatchObject({ basePrice: 9000, defaultPrice: 9000 });
    expect(json.units).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: boxUnitId, code: expect.any(String) })]),
    );
    expect(json.customers.map((c: { id: string }) => c.id)).toEqual([customerId]);
    expect(json.customers.some((c: { id: string }) => c.id === deletedCustomerId)).toBe(false);
    expect(json.customerGroups.map((g: { id: string }) => g.id)).toEqual([groupId]);
    expect(json.customerGroups[0].discount).toBe(10);
  });
});
