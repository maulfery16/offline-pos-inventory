/**
 * DB-backed tests for the sales-by-item report route: void exclusion, branch
 * isolation, base-unit qty normalization, search/sort/pagination, role guard.
 * Opt-in: `npm run test:db`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { wibDate } from '@/features/reports/reportRange';
import { GET as salesGet } from '../../reports/sales-by-item/route';

const run = process.env.RUN_DB_TESTS === '1' && !!process.env.JWT_SECRET;
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const suffix = Date.now().toString(36).toUpperCase();

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

describe.skipIf(!run)('sales by item report integration', () => {
  let tenantId = '';
  let branch1Id = '';
  let branch2Id = '';
  let deviceId = '';
  let productAId = '';
  let productBId = '';
  let deletedBranchId = '';
  let ownerToken = '';
  let adminToken = '';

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
    salesGet(
      new NextRequest(`http://localhost/api/reports/sales-by-item?${query}`, {
        headers: headersFor(token),
      }),
    );

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Sales Item ${suffix}`, code: `SI${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch1 = await prisma.branch.create({
      data: { tenantId, code: `A1${suffix.slice(-8)}`, name: 'Sales Branch 1' },
    });
    branch1Id = branch1.id;
    const branch2 = await prisma.branch.create({
      data: { tenantId, code: `A2${suffix.slice(-8)}`, name: 'Sales Branch 2' },
    });
    branch2Id = branch2.id;
    const deletedBranch = await prisma.branch.create({
      data: { tenantId, code: `A3${suffix.slice(-8)}`, name: 'Deleted Sales Branch', deletedAt: new Date() },
    });
    deletedBranchId = deletedBranch.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId: branch1Id, name: 'Sales Device' },
    });
    deviceId = device.id;

    const owner = await prisma.user.create({
      data: {
        tenantId,
        name: 'Sales Owner',
        email: `sales-owner-${suffix}@test.local`.toLowerCase(),
        role: 'owner',
        pinHash: 'x',
      },
    });
    const admin = await prisma.user.create({
      data: {
        tenantId,
        branchId: branch1Id,
        name: 'Sales Admin',
        email: `sales-admin-${suffix}@test.local`.toLowerCase(),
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

    const productA = await prisma.product.create({
      data: { tenantId, sku: `SI-A-${suffix}`, name: 'Product A', itemType: 'INV', defaultPrice: 10000 },
    });
    productAId = productA.id;
    const productB = await prisma.product.create({
      data: { tenantId, sku: `SI-B-${suffix}`, name: 'Product B', itemType: 'INV', defaultPrice: 5000 },
    });
    productBId = productB.id;

    const now = new Date();
    const makeBatch = (branchId: string, productId: string, cost: number) =>
      prisma.inventoryBatch.create({
        data: {
          tenantId,
          branchId,
          productId,
          receivedDate: now,
          unitCost: cost,
          initialQty: 100,
          currentQty: 100,
        },
      });
    const batchA1 = await makeBatch(branch1Id, productAId, 500);
    const batchB1 = await makeBatch(branch1Id, productBId, 2000);
    const batchA2 = await makeBatch(branch2Id, productAId, 1000);

    const makeTx = async (
      branchId: string,
      status: string,
      items: Array<{
        productId: string;
        quantity: number;
        unitFactor?: number;
        price: number;
        discount?: number;
        batchId?: string;
        qtyDeducted?: number;
        costApplied?: number;
      }>,
    ) => {
      const tx = await prisma.transaction.create({
        data: {
          id: randomUUID(),
          tenantId,
          branchId,
          receiptNumber: `RCP-${randomUUID().slice(0, 8)}`,
          totalAmount: 0,
          paymentMethod: 'tunai',
          status,
          transactionDate: now,
        },
      });
      for (const item of items) {
        const created = await prisma.transactionItem.create({
          data: {
            transactionId: tx.id,
            productId: item.productId,
            quantity: item.quantity,
            unitFactor: item.unitFactor ?? 1,
            sellingPrice: item.price,
            discountAmount: item.discount ?? 0,
          },
        });
        if (item.batchId) {
          await prisma.transactionItemBatch.create({
            data: {
              transactionItemId: created.id,
              inventoryBatchId: item.batchId,
              qtyDeducted: item.qtyDeducted ?? item.quantity,
              costApplied: item.costApplied ?? 0,
            },
          });
        }
      }
    };

    // branch1 posted: A qty 2 × factor 12 → 24 base; revenue 2*10000-1000=19000; cogs 24*500=12000
    await makeTx(branch1Id, 'posted', [
      { productId: productAId, quantity: 2, unitFactor: 12, price: 10000, discount: 1000, batchId: batchA1.id, qtyDeducted: 24, costApplied: 500 },
      { productId: productBId, quantity: 1, price: 5000, batchId: batchB1.id, qtyDeducted: 1, costApplied: 2000 },
    ]);
    // branch1 void: excluded
    await makeTx(branch1Id, 'void', [
      { productId: productAId, quantity: 5, price: 10000, batchId: batchA1.id, qtyDeducted: 5, costApplied: 500 },
    ]);
    // branch2 posted: A qty 3 → revenue 27000; cogs 3000
    await makeTx(branch2Id, 'posted', [
      { productId: productAId, quantity: 3, price: 9000, batchId: batchA2.id, qtyDeducted: 3, costApplied: 1000 },
    ]);
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.transaction.deleteMany({ where: { tenantId } });
    await prisma.inventoryBatch.deleteMany({ where: { tenantId } });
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

  it('excludes void transactions and scopes to branch with base-unit qty', async () => {
    const json = await (await get(range())).json();
    expect(json.summary).toEqual({
      productCount: 2,
      totalQty: 25,
      totalRevenue: 24000,
      totalCogs: 14000,
      totalGrossProfit: 10000,
      transactionCount: 1,
    });
    const a = json.data.find((r: { productId: string }) => r.productId === productAId);
    expect(a).toMatchObject({
      qty: 24,
      transactionCount: 1,
      revenue: 19000,
      cogs: 12000,
      grossProfit: 7000,
      marginPct: 36.84,
    });
    const b = json.data.find((r: { productId: string }) => r.productId === productBId);
    expect(b).toMatchObject({ qty: 1, revenue: 5000, cogs: 2000, grossProfit: 3000 });
  });

  it('combines branches for owner branchId=all', async () => {
    const json = await (await get(`${range()}&branchId=all`)).json();
    expect(json.summary).toMatchObject({
      productCount: 2,
      totalQty: 28,
      totalRevenue: 51000,
      totalCogs: 17000,
      totalGrossProfit: 34000,
      transactionCount: 2,
    });
    const a = json.data.find((r: { productId: string }) => r.productId === productAId);
    expect(a).toMatchObject({ qty: 27, transactionCount: 2, revenue: 46000, cogs: 15000, grossProfit: 31000 });
  });

  it('keeps summary whole-range when searching, and paginates/sorts', async () => {
    const search = await (await get(`${range()}&branchId=all&q=Product%20A`)).json();
    expect(search.data).toHaveLength(1);
    expect(search.data[0].productId).toBe(productAId);
    expect(search.summary.totalQty).toBe(28);

    const asc = await (await get(`${range()}&sort=qty&order=asc`)).json();
    expect(asc.data.map((r: { productId: string }) => r.productId)).toEqual([productBId, productAId]);

    const fallback = await get(`${range()}&sort=evil&order=sideways`);
    expect(fallback.status).toBe(200);
    const fallbackJson = await fallback.json();
    expect(fallbackJson.data.map((r: { productId: string }) => r.productId)).toEqual([
      productAId,
      productBId,
    ]);

    const far = await (await get(`${range()}&page=99`)).json();
    expect(far.data).toEqual([]);
    expect(far.pagination.totalPages).toBe(1);
  });

  it('returns zeroed summary and empty rows for a range with no sales', async () => {
    const json = await (await get('from=2020-01-01&to=2020-01-01')).json();
    expect(json.summary).toEqual({
      productCount: 0,
      totalQty: 0,
      totalRevenue: 0,
      totalCogs: 0,
      totalGrossProfit: 0,
      transactionCount: 0,
    });
    expect(json.data).toEqual([]);
    expect(json.pagination.totalPages).toBe(1);
  });

  it('rejects invalid range, non-owner, and invalid/foreign/deleted branch ids', async () => {
    expect((await get('from=bad&to=bad')).status).toBe(400);
    expect((await get(`${range()}`, adminToken)).status).toBe(403);
    expect((await get(`${range()}&branchId=not-a-uuid`)).status).toBe(400);
    expect((await get(`${range()}&branchId=${randomUUID()}`)).status).toBe(404);
    expect((await get(`${range()}&branchId=${deletedBranchId}`)).status).toBe(404);
  });
});
