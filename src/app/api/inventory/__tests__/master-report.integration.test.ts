/**
 * DB-backed tests for the master report route: type validation, soft-delete
 * exclusion, stock summary, search, pagination, and role guard.
 * Opt-in: `npm run test:db`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as masterGet } from '../../reports/master/route';

const run = process.env.RUN_DB_TESTS === '1' && !!process.env.JWT_SECRET;
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const suffix = Date.now().toString(36).toUpperCase();

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

describe.skipIf(!run)('master report integration', () => {
  let tenantId = '';
  let branchId = '';
  let deviceId = '';
  let ownerToken = '';
  let adminToken = '';
  const activeSku = `MST-ACT-${suffix}`;
  const deletedSku = `MST-DEL-${suffix}`;

  function headersFor(token: string) {
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      'x-branch-id': branchId,
      'x-device-id': deviceId,
    };
  }

  const get = (query: string, token = ownerToken) =>
    masterGet(
      new NextRequest(`http://localhost/api/reports/master?${query}`, {
        headers: headersFor(token),
      }),
    );

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Master Report ${suffix}`, code: `MR${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch = await prisma.branch.create({
      data: { tenantId, code: `M1${suffix.slice(-8)}`, name: 'Master Branch' },
    });
    branchId = branch.id;
    const otherBranch = await prisma.branch.create({
      data: { tenantId, code: `M2${suffix.slice(-8)}`, name: 'Other Master Branch' },
    });
    const device = await prisma.device.create({
      data: { tenantId, branchId, name: 'Master Device' },
    });
    deviceId = device.id;

    const owner = await prisma.user.create({
      data: {
        tenantId,
        name: 'Master Owner',
        email: `master-owner-${suffix}@test.local`.toLowerCase(),
        role: 'owner',
        pinHash: 'x',
      },
    });
    const admin = await prisma.user.create({
      data: {
        tenantId,
        branchId,
        name: 'Master Admin',
        email: `master-admin-${suffix}@test.local`.toLowerCase(),
        role: 'admin',
        pinHash: 'x',
      },
    });
    ownerToken = await signToken({
      tenantId,
      branchId,
      deviceId,
      role: 'owner',
      userId: owner.id,
      userName: owner.name,
    });
    adminToken = await signToken({
      tenantId,
      branchId,
      deviceId,
      role: 'admin',
      userId: admin.id,
      userName: admin.name,
    });

    const activeProduct = await prisma.product.create({
      data: { tenantId, sku: activeSku, name: 'Active Product', itemType: 'INV', defaultPrice: 0, barcode: `BC-${suffix}` },
    });
    const deletedProduct = await prisma.product.create({
      data: { tenantId, sku: deletedSku, name: 'Deleted Product', itemType: 'INV', defaultPrice: 0, deletedAt: new Date() },
    });
    await prisma.inventoryBatch.createMany({
      data: [
        { tenantId, branchId, productId: activeProduct.id, receivedDate: new Date(), unitCost: 1000, initialQty: 4, currentQty: 4 },
        { tenantId, branchId, productId: activeProduct.id, receivedDate: new Date(), unitCost: 1, initialQty: 100, currentQty: 100, deletedAt: new Date() },
        { tenantId, branchId, productId: deletedProduct.id, receivedDate: new Date(), unitCost: 5000, initialQty: 9, currentQty: 9 },
        { tenantId, branchId: otherBranch.id, productId: activeProduct.id, receivedDate: new Date(), unitCost: 999, initialQty: 10, currentQty: 10 },
      ],
    });

    await prisma.supplier.createMany({
      data: [
        { tenantId, code: `SACT${suffix.slice(-7)}`, name: 'Active Supplier' },
        { tenantId, code: `SDEL${suffix.slice(-7)}`, name: 'Deleted Supplier', deletedAt: new Date() },
      ],
    });

    const group = await prisma.customerGroup.create({
      data: { tenantId, code: `G${suffix.slice(-8)}`, name: 'Group A', priceLevel: 1, discount: 5 },
    });
    await prisma.customer.createMany({
      data: [
        { tenantId, code: `CACT${suffix.slice(-7)}`, name: 'Active Customer', phone: '0812', customerGroupId: group.id },
        { tenantId, code: `CDEL${suffix.slice(-7)}`, name: 'Deleted Customer', phone: '0813', customerGroupId: group.id, deletedAt: new Date() },
      ],
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.inventoryBatch.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.customer.deleteMany({ where: { tenantId } });
    await prisma.customerGroup.deleteMany({ where: { tenantId } });
    await prisma.supplier.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  it('validates type and role', async () => {
    expect((await get('')).status).toBe(400);
    expect((await get('type=unknown')).status).toBe(400);
    expect((await get('type=products', adminToken)).status).toBe(403);
  });

  it('lists active products and excludes deleted products/batches from summary', async () => {
    const res = await get('type=products');
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.counts).toEqual({ products: 1, suppliers: 1, customers: 1 });
    expect(json.summary).toEqual({ totalStock: 4, totalStockValue: 4000 });
    expect(json.data).toHaveLength(1);
    expect(json.data[0].sku).toBe(activeSku);
    expect(json.data[0].stockQty).toBe(4);
    expect(json.data[0].stockValue).toBe(4000);
  });

  it('supports search, empty results, and out-of-range pagination', async () => {
    const found = await (await get('type=products&q=Active')).json();
    expect(found.data).toHaveLength(1);
    expect(found.pagination.total).toBe(1);

    const missing = await (await get('type=products&q=no-such-item')).json();
    expect(missing.data).toEqual([]);
    expect(missing.pagination.totalPages).toBe(1);

    const far = await (await get('type=products&page=99')).json();
    expect(far.data).toEqual([]);
    expect(far.pagination.total).toBe(1);
  });

  it('lists active suppliers and customers with group info', async () => {
    const suppliers = await (await get('type=suppliers')).json();
    expect(suppliers.data.map((s: { name: string }) => s.name)).toEqual(['Active Supplier']);

    const customers = await (await get('type=customers')).json();
    expect(customers.data).toHaveLength(1);
    expect(customers.data[0].name).toBe('Active Customer');
    expect(customers.data[0].groupName).toBe('Group A');
    expect(customers.data[0].groupDiscount).toBe(5);
  });
});
