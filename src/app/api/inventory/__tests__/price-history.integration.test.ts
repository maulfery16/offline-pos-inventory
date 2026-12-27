/**
 * DB-backed tests for the price-history report route: branch isolation,
 * date range, product search (including soft-deleted products), role guard.
 * Opt-in: `npm run test:db`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { wibDate } from '@/features/reports/reportRange';
import { GET as historyGet } from '../../reports/price-history/route';

const run = process.env.RUN_DB_TESTS === '1' && !!process.env.JWT_SECRET;
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const suffix = Date.now().toString(36).toUpperCase();

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

describe.skipIf(!run)('price history report integration', () => {
  let tenantId = '';
  let branch1Id = '';
  let branch2Id = '';
  let deviceId = '';
  let activeProductId = '';
  let deletedProductId = '';
  let ownerToken = '';
  let adminToken = '';
  let rowBranch2Id = '';
  let rowDeletedProductId = '';

  function headersFor(token: string) {
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      'x-branch-id': branch1Id,
      'x-device-id': deviceId,
    };
  }

  const get = (query: string, token = ownerToken) =>
    historyGet(
      new NextRequest(`http://localhost/api/reports/price-history?${query}`, {
        headers: headersFor(token),
      }),
    );

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Price History ${suffix}`, code: `PH${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch1 = await prisma.branch.create({
      data: { tenantId, code: `H1${suffix.slice(-8)}`, name: 'History Branch 1' },
    });
    branch1Id = branch1.id;
    const branch2 = await prisma.branch.create({
      data: { tenantId, code: `H2${suffix.slice(-8)}`, name: 'History Branch 2' },
    });
    branch2Id = branch2.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId: branch1Id, name: 'History Device' },
    });
    deviceId = device.id;

    const owner = await prisma.user.create({
      data: {
        tenantId,
        name: 'History Owner',
        email: `history-owner-${suffix}@test.local`.toLowerCase(),
        role: 'owner',
        pinHash: 'x',
      },
    });
    const admin = await prisma.user.create({
      data: {
        tenantId,
        branchId: branch1Id,
        name: 'History Admin',
        email: `history-admin-${suffix}@test.local`.toLowerCase(),
        role: 'admin',
        pinHash: 'x',
      },
    });
    ownerToken = await signToken({
      tenantId,
      branchId: branch1Id,
      deviceId,
      role: 'owner',
      userId: owner.id,
      userName: owner.name,
    });
    adminToken = await signToken({
      tenantId,
      branchId: branch1Id,
      deviceId,
      role: 'admin',
      userId: admin.id,
      userName: admin.name,
    });

    const activeProduct = await prisma.product.create({
      data: { tenantId, sku: `PH-ACT-${suffix}`, name: 'Active Price Item', itemType: 'INV', defaultPrice: 0 },
    });
    activeProductId = activeProduct.id;
    const deletedProduct = await prisma.product.create({
      data: { tenantId, sku: `PH-DEL-${suffix}`, name: 'Deleted Price Item', itemType: 'INV', defaultPrice: 0, deletedAt: new Date() },
    });
    deletedProductId = deletedProduct.id;

    const now = new Date();
    const old = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000);
    await prisma.priceHistory.createMany({
      data: [
        { tenantId, branchId: branch1Id, productId: activeProductId, oldPrice: 10000, newPrice: 12000, source: 'edit', changedAt: now, changedBy: 'Admin 1' },
        { tenantId, branchId: branch2Id, productId: activeProductId, oldPrice: 12000, newPrice: 13000, source: 'inbound', changedAt: now, changedBy: 'Admin 2' },
        { tenantId, branchId: branch1Id, productId: deletedProductId, oldPrice: 0, newPrice: 5000, source: 'create', changedAt: now, changedBy: 'Admin 1' },
        { tenantId, branchId: branch1Id, productId: activeProductId, oldPrice: 9000, newPrice: 10000, source: 'edit', changedAt: old, changedBy: 'Admin 1' },
      ],
    });
    const branch2Row = await prisma.priceHistory.findFirst({
      where: { tenantId, branchId: branch2Id },
      select: { id: true },
    });
    rowBranch2Id = branch2Row?.id ?? '';
    const deletedRow = await prisma.priceHistory.findFirst({
      where: { tenantId, productId: deletedProductId },
      select: { id: true },
    });
    rowDeletedProductId = deletedRow?.id ?? '';
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.priceHistory.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  const range = () => {
    const today = wibDate(Date.now());
    return `from=${today}&to=${today}`;
  };

  it('scopes to the branch and date range, keeping deleted-product history', async () => {
    const res = await get(range());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toHaveLength(2);
    const productIds = json.data.map((r: { productId: string }) => r.productId);
    expect(productIds).toContain(activeProductId);
    expect(productIds).toContain(deletedProductId);
    expect(json.data.find((r: { productId: string }) => r.productId === deletedProductId)?.productName).toBe('Deleted Price Item');
  });

  it('includes all branches for owner branchId=all', async () => {
    const json = await (await get(`${range()}&branchId=all`)).json();
    expect(json.data).toHaveLength(3);
    const ids = json.data.map((r: { id: string }) => r.id);
    expect(ids).toContain(rowBranch2Id);
    expect(ids).toContain(rowDeletedProductId);
  });

  it('filters by product name/sku and handles empty/out-of-range pages', async () => {
    const byName = await (await get(`${range()}&q=Active Price`)).json();
    expect(byName.data).toHaveLength(1);
    expect(byName.data[0].productId).toBe(activeProductId);

    const bySku = await (await get(`${range()}&q=PH-DEL-${suffix}`)).json();
    expect(bySku.data).toHaveLength(1);
    expect(bySku.data[0].id).toBe(rowDeletedProductId);

    const far = await (await get(`${range()}&page=99`)).json();
    expect(far.data).toEqual([]);
  });

  it('rejects invalid range and non-owner', async () => {
    expect((await get('from=bad&to=bad')).status).toBe(400);
    expect((await get(range(), adminToken)).status).toBe(403);
  });
});
