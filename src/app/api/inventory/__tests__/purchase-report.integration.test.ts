/**
 * DB-backed tests for the purchase report route: branch isolation and
 * posted-only supplier credits. Opt-in: `npm run test:db`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as purchaseGet } from '../../reports/purchase/route';
import { wibDate } from '@/features/reports/reportRange';

const run = process.env.RUN_DB_TESTS === '1' && !!process.env.JWT_SECRET;
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

const suffix = Date.now().toString(36).toUpperCase();

describe.skipIf(!run)('purchase report integration', () => {
  let tenantId = '';
  let branch1Id = '';
  let branch2Id = '';
  let deviceId = '';
  let supplier1Id = '';
  let supplier2Id = '';
  let productId = '';
  let ownerToken = '';
  let adminToken = '';
  let credit1Id = '';
  let credit2Id = '';

  function headersFor(token: string, branchId: string) {
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      'x-branch-id': branchId,
      'x-device-id': deviceId,
    };
  }

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Purchase Report ${suffix}`, code: `PR${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch1 = await prisma.branch.create({
      data: { tenantId, code: `P1${suffix.slice(-8)}`, name: 'Purchase Branch 1' },
    });
    branch1Id = branch1.id;
    const branch2 = await prisma.branch.create({
      data: { tenantId, code: `P2${suffix.slice(-8)}`, name: 'Purchase Branch 2' },
    });
    branch2Id = branch2.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId: branch1Id, name: 'Purchase Device' },
    });
    deviceId = device.id;

    const owner = await prisma.user.create({
      data: {
        tenantId,
        name: 'Purchase Owner',
        email: `purchase-owner-${suffix}@test.local`.toLowerCase(),
        role: 'owner',
        pinHash: 'x',
      },
    });
    const admin = await prisma.user.create({
      data: {
        tenantId,
        branchId: branch1Id,
        name: 'Purchase Admin',
        email: `purchase-admin-${suffix}@test.local`.toLowerCase(),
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

    const supplier1 = await prisma.supplier.create({
      data: { tenantId, code: `S1${suffix.slice(-8)}`, name: 'Supplier One' },
    });
    supplier1Id = supplier1.id;
    const supplier2 = await prisma.supplier.create({
      data: { tenantId, code: `S2${suffix.slice(-8)}`, name: 'Supplier Two' },
    });
    supplier2Id = supplier2.id;

    const product = await prisma.product.create({
      data: { tenantId, sku: `PRD-${suffix}`, name: 'Purchase Item', itemType: 'INV', defaultPrice: 0 },
    });
    productId = product.id;

    const now = new Date();
    const receipt1 = await prisma.goodsReceipt.create({
      data: {
        tenantId,
        branchId: branch1Id,
        supplierId: supplier1Id,
        invoiceNumber: `INV-1-${suffix}`,
        receivedDate: now,
      },
    });
    await prisma.inventoryBatch.create({
      data: {
        tenantId,
        branchId: branch1Id,
        productId,
        receiptId: receipt1.id,
        receivedDate: now,
        unitCost: 1000,
        initialQty: 10,
        currentQty: 10,
      },
    });

    const receipt2 = await prisma.goodsReceipt.create({
      data: {
        tenantId,
        branchId: branch2Id,
        supplierId: supplier2Id,
        invoiceNumber: `INV-2-${suffix}`,
        receivedDate: now,
      },
    });
    await prisma.inventoryBatch.create({
      data: {
        tenantId,
        branchId: branch2Id,
        productId,
        receiptId: receipt2.id,
        receivedDate: now,
        unitCost: 2000,
        initialQty: 5,
        currentQty: 5,
      },
    });

    const makeCredit = async (branchId: string, supplierId: string, supplierName: string, doc: string, status: string, totalCost: number) => {
      const stockOut = await prisma.stockOut.create({
        data: {
          tenantId,
          branchId,
          documentNumber: `OUT-${doc}`,
          outDate: now,
          reason: 'return',
          totalCost,
        },
      });
      return prisma.supplierCredit.create({
        data: {
          tenantId,
          branchId,
          supplierId,
          supplierName,
          stockOutId: stockOut.id,
          documentNumber: doc,
          creditDate: now,
          totalCost,
          status,
        },
      });
    };
    const credit1 = await makeCredit(branch1Id, supplier1Id, 'Supplier One', `RET-1-${suffix}`, 'posted', 3000);
    credit1Id = credit1.id;
    await makeCredit(branch1Id, supplier1Id, 'Supplier One', `RET-VOID-${suffix}`, 'void', 999);
    const credit2 = await makeCredit(branch2Id, supplier2Id, 'Supplier Two', `RET-2-${suffix}`, 'posted', 500);
    credit2Id = credit2.id;
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.supplierCredit.deleteMany({ where: { tenantId } });
    await prisma.stockOut.deleteMany({ where: { tenantId } });
    await prisma.inventoryBatch.deleteMany({ where: { tenantId } });
    await prisma.goodsReceipt.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.supplier.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  const range = () => {
    const today = wibDate(Date.now());
    return `from=${today}&to=${today}`;
  };

  it('scopes to the branch, excludes void credits, and maps totals', async () => {
    const res = await purchaseGet(
      new NextRequest(`http://localhost/api/reports/purchase?${range()}`, {
        headers: headersFor(ownerToken, branch1Id),
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.summary).toEqual({
      invoiceCount: 1,
      totalQty: 10,
      totalCogs: 10000,
      returnCount: 1,
      totalReturns: 3000,
    });
    expect(json.perSupplier).toEqual([
      { supplierId: supplier1Id, supplierName: 'Supplier One', invoiceCount: 1, totalQty: 10, totalCogs: 10000 },
    ]);
    expect(json.perItem).toEqual([
      { productId, sku: `PRD-${suffix}`, productName: 'Purchase Item', qty: 10, totalCogs: 10000 },
    ]);
    expect(json.returns.map((r: { id: string }) => r.id)).toEqual([credit1Id]);
  });

  it('includes all branches for owner branchId=all', async () => {
    const res = await purchaseGet(
      new NextRequest(`http://localhost/api/reports/purchase?${range()}&branchId=all`, {
        headers: headersFor(ownerToken, branch1Id),
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.summary.invoiceCount).toBe(2);
    expect(json.summary.totalQty).toBe(15);
    expect(json.summary.totalCogs).toBe(20000);
    expect(json.summary.returnCount).toBe(2);
    expect(json.summary.totalReturns).toBe(3500);
    expect(new Set(json.returns.map((r: { id: string }) => r.id))).toEqual(new Set([credit1Id, credit2Id]));
  });

  it('paginates suppliers, items, and returns server-side', async () => {
    const res = await purchaseGet(
      new NextRequest(
        `http://localhost/api/reports/purchase?${range()}&branchId=all&supplierPage=1&supplierLimit=1&itemPage=1&itemLimit=1&returnPage=1&returnLimit=1`,
        { headers: headersFor(ownerToken, branch1Id) },
      ),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.perSupplier).toHaveLength(1);
    expect(json.pagination.suppliers).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(json.perItem).toHaveLength(1);
    expect(json.pagination.items).toEqual({ page: 1, limit: 1, total: 1, totalPages: 1 });
    expect(json.returns).toHaveLength(1);
    expect(json.pagination.returns).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });

    const page2 = await purchaseGet(
      new NextRequest(
        `http://localhost/api/reports/purchase?${range()}&branchId=all&supplierPage=2&supplierLimit=1&returnPage=2&returnLimit=1`,
        { headers: headersFor(ownerToken, branch1Id) },
      ),
    );
    const page2Json = await page2.json();
    expect(page2Json.perSupplier).toHaveLength(1);
    expect(page2Json.returns).toHaveLength(1);
    expect(page2Json.returns[0].id).not.toBe(json.returns[0].id);
  });

  it('rejects non-owner and invalid range', async () => {
    const forbidden = await purchaseGet(
      new NextRequest(`http://localhost/api/reports/purchase?${range()}`, {
        headers: headersFor(adminToken, branch1Id),
      }),
    );
    expect(forbidden.status).toBe(403);

    const bad = await purchaseGet(
      new NextRequest('http://localhost/api/reports/purchase?from=bad&to=bad', {
        headers: headersFor(ownerToken, branch1Id),
      }),
    );
    expect(bad.status).toBe(400);
  });
});
