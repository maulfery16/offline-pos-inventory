/**
 * DB-backed route tests for stock document idempotency and reversals.
 * Opt-in: `npm run test:db` (needs a seeded development database).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import { prisma } from '@/core/db/prisma';
import { getOrCreateTestDevice } from './deviceFixture';
import { POST as stockOutPost } from '../stock-out/route';
import { POST as stockOutVoid } from '../stock-out/[id]/void/route';
import { POST as transferPost } from '../transfer/route';
import { POST as transferVoid } from '../transfer/[id]/void/route';
import { POST as openingPost } from '../opening/route';
import { POST as openingVoid } from '../opening/[id]/void/route';
import { POST as stockCountPost } from '../stock-count/route';
import { POST as stockCountVoid } from '../stock-count/[id]/void/route';
import { GET as reportGet } from '../../reports/inventory/route';
import { POST as inboundPost } from '../../inbound/route';
import { GET as receiptsGet } from '../../inbound/receipts/route';
import { POST as loginPost } from '../../auth/login/route';
import { POST as logoutPost } from '../../auth/logout/route';

const run = process.env.RUN_DB_TESTS === '1';

interface Fixture {
  tenantId: string;
  branchId: string;
  branch2Id: string;
  deviceId: string;
  supplierId: string;
  token: string;
  ownerToken: string;
  owner2Token: string;
  cashierToken: string;
  adminName: string;
  adminEmail: string;
  unitId: string;
  productA: string;
  productB: string;
  productC: string;
  productD: string;
  productE: string;
  batchA: string;
  batchB: string;
  batchD: string;
}

let fx: Fixture;

const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function call(
  handler: (_req: NextRequest, _ctx: { params: Promise<{ id: string }> }) => Promise<Response>,
  path: string,
  body: unknown,
  id = 'unused',
  token = fx.token,
  branchId = fx.branchId,
) {
  const request = new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-tenant-id': fx.tenantId,
      'x-branch-id': branchId,
      'x-device-id': fx.deviceId,
    },
    body: JSON.stringify(body),
  });
  const response = await handler(request, { params: Promise.resolve({ id }) });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function reportRequest(token: string, query: string) {
  const request = new NextRequest(`http://localhost/api/reports/inventory?${query}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-tenant-id': fx.tenantId,
      'x-branch-id': fx.branchId,
      'x-device-id': fx.deviceId,
    },
  });
  const response = await reportGet(request);
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function receiptsRequest(token: string, query = '') {
  const request = new NextRequest(`http://localhost/api/inbound/receipts?${query}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-tenant-id': fx.tenantId,
      'x-branch-id': fx.branchId,
      'x-device-id': fx.deviceId,
    },
  });
  const response = await receiptsGet(request);
  return { status: response.status, body: await response.json().catch(() => null) };
}

describe.skipIf(!run)('stock document routes: idempotency and void', () => {
  beforeAll(async () => {
    const device = await getOrCreateTestDevice();
    const admin = await prisma.user.findFirst({
      where: {
        tenantId: device.tenantId,
        branchId: device.branchId,
        role: 'admin',
        deletedAt: null,
        isActive: true,
      },
      select: { id: true, name: true, email: true },
    });
    if (!admin) throw new Error('test:db needs an active admin user');
    const owner = await prisma.user.findFirst({
      where: { tenantId: device.tenantId, role: 'owner', deletedAt: null, isActive: true },
      select: { id: true, name: true },
    });

    const suffix = Date.now().toString(36).toUpperCase();
    const branch2 = await prisma.branch.create({
      data: { tenantId: device.tenantId, code: `TD${suffix.slice(-6)}`, name: `Test DB Branch ${suffix}` },
    });
    const supplier = await prisma.supplier.create({
      data: { tenantId: device.tenantId, code: `TS${suffix.slice(-6)}`, name: `Test DB Supplier ${suffix}` },
    });
    const makeProduct = (name: string, sku: string) =>
      prisma.product.create({
        data: {
          tenantId: device.tenantId,
          sku,
          name,
          itemType: 'INV',
          trackExpiry: false,
          defaultPrice: 1000,
          basePrice: 1000,
          baseCost: 500,
        },
      });
    const productA = await makeProduct(`Test A ${suffix}`, `TDA-${suffix}`);
    const productB = await makeProduct(`Test B ${suffix}`, `TDB-${suffix}`);
    const productC = await makeProduct(`Test C ${suffix}`, `TDC-${suffix}`);
    const productD = await makeProduct(`Test D ${suffix}`, `TDD-${suffix}`);
    const unit = await prisma.unit.create({
      data: { tenantId: device.tenantId, code: `TU${suffix.slice(-5)}`, name: `Test Unit ${suffix}` },
    });
    const productE = await prisma.product.create({
      data: {
        tenantId: device.tenantId,
        sku: `TDE-${suffix}`,
        name: `Test E ${suffix}`,
        itemType: 'INV',
        trackExpiry: false,
        defaultPrice: 1000,
        basePrice: 1000,
        baseCost: 300,
        baseUnitId: unit.id,
        unitId: unit.id,
      },
    });
    await prisma.productBranch.create({
      data: {
        tenantId: device.tenantId,
        branchId: branch2.id,
        productId: productE.id,
        baseCost: 900,
        basePrice: 1000,
      },
    });

    const makeBatch = (productId: string, batchNumber: string) =>
      prisma.inventoryBatch.create({
        data: {
          tenantId: device.tenantId,
          branchId: device.branchId,
          productId,
          batchNumber,
          receivedDate: new Date('2026-12-01T00:00:00.000Z'),
          unitCost: 500,
          initialQty: 10,
          currentQty: 10,
        },
      });
    const batchA = await makeBatch(productA.id, `BA-${suffix}`);
    const batchB = await makeBatch(productB.id, `BB-${suffix}`);
    const batchD = await makeBatch(productD.id, `BD-${suffix}`);

    const token = await new SignJWT({
      tenantId: device.tenantId,
      branchId: device.branchId,
      deviceId: device.id,
      role: 'admin',
      userId: admin.id,
      userName: admin.name,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));

    const ownerToken = await new SignJWT({
      tenantId: device.tenantId,
      branchId: device.branchId,
      deviceId: device.id,
      role: 'owner',
      userId: owner?.id,
      userName: owner?.name,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));

    const owner2Token = await new SignJWT({
      tenantId: device.tenantId,
      branchId: branch2.id,
      deviceId: device.id,
      role: 'owner',
      userId: owner?.id,
      userName: owner?.name,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));

    const cashierToken = await new SignJWT({
      tenantId: device.tenantId,
      branchId: device.branchId,
      deviceId: device.id,
      role: 'kasir',
      userId: admin.id,
      userName: admin.name,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));

    fx = {
      tenantId: device.tenantId,
      branchId: device.branchId,
      branch2Id: branch2.id,
      deviceId: device.id,
      supplierId: supplier.id,
      token,
      ownerToken,
      owner2Token,
      cashierToken,
      adminName: admin.name,
      adminEmail: admin.email ?? '',
      unitId: unit.id,
      productA: productA.id,
      productB: productB.id,
      productC: productC.id,
      productD: productD.id,
      productE: productE.id,
      batchA: batchA.id,
      batchB: batchB.id,
      batchD: batchD.id,
    };
  });

  afterAll(async () => {
    if (!fx) return;
    const products = [fx.productA, fx.productB, fx.productC, fx.productD, fx.productE];
    await prisma.goodsReceipt.deleteMany({
      where: { batches: { some: { productId: fx.productE } } },
    });
    await prisma.stockOut.deleteMany({ where: { items: { some: { productId: { in: products } } } } });
    await prisma.stockTransfer.deleteMany({ where: { items: { some: { productId: { in: products } } } } });
    await prisma.openingStock.deleteMany({ where: { items: { some: { productId: { in: products } } } } });
    await prisma.stockCount.deleteMany({ where: { items: { some: { productId: { in: products } } } } });
    await prisma.stockMovement.deleteMany({ where: { productId: { in: products } } });
    await prisma.inventoryBatch.deleteMany({ where: { productId: { in: products } } });
    await prisma.product.deleteMany({ where: { id: { in: products } } });
    await prisma.unit.delete({ where: { id: fx.unitId } });
    await prisma.supplier.delete({ where: { id: fx.supplierId } });
    await prisma.branch.delete({ where: { id: fx.branch2Id } });
    await prisma.$disconnect();
  });

  it('replays a stock-out with the same requestId and voids it idempotently', async () => {
    const requestId = randomUUID();
    const body = {
      requestId,
      outDate: today,
      reason: 'return_supplier',
      supplierId: fx.supplierId,
      rows: [{ batchId: fx.batchA, qty: 2 }],
    };
    const first = await call(stockOutPost as never, '/api/inventory/stock-out', body);
    const second = await call(stockOutPost as never, '/api/inventory/stock-out', body);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.documentNumber).toBe(first.body.documentNumber);
    expect(second.body.replayed).toBe(true);

    const batch = await prisma.inventoryBatch.findUnique({ where: { id: fx.batchA }, select: { currentQty: true } });
    expect(batch?.currentQty).toBe(8);
    const doc = await prisma.stockOut.findUnique({
      where: { tenantId_requestId: { tenantId: fx.tenantId, requestId } },
      select: { id: true },
    });
    expect(doc).not.toBeNull();
    const credit = await prisma.supplierCredit.findUnique({
      where: { stockOutId: doc!.id },
      select: { totalCost: true, status: true },
    });
    expect(Number(credit?.totalCost)).toBe(1000);
    expect(credit?.status).toBe('posted');

    const voided = await call(stockOutVoid as never, `/api/inventory/stock-out/${doc!.id}/void`, { reason: 'test' }, doc!.id);
    const voidedAgain = await call(stockOutVoid as never, `/api/inventory/stock-out/${doc!.id}/void`, { reason: 'test' }, doc!.id);
    expect(voided.status).toBe(200);
    expect(voidedAgain.status).toBe(200);
    expect(voidedAgain.body.replayed).toBe(true);
    const restored = await prisma.inventoryBatch.findUnique({ where: { id: fx.batchA }, select: { currentQty: true } });
    expect(restored?.currentQty).toBe(10);
    const voidedCredit = await prisma.supplierCredit.findUnique({
      where: { stockOutId: doc!.id },
      select: { status: true },
    });
    expect(voidedCredit?.status).toBe('void');
  });

  it('voids a stock-out once when two void requests arrive together', async () => {
    const batch = await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        productId: fx.productC,
        batchNumber: `VC-${Date.now()}`,
        receivedDate: new Date('2026-12-01T00:00:00.000Z'),
        unitCost: 500,
        initialQty: 10,
        currentQty: 10,
      },
    });
    const requestId = randomUUID();
    const out = await call(stockOutPost as never, '/api/inventory/stock-out', {
      requestId,
      outDate: today,
      reason: 'damaged',
      rows: [{ batchId: batch.id, qty: 2 }],
    });
    expect(out.status).toBe(201);
    const doc = await prisma.stockOut.findUnique({
      where: { tenantId_requestId: { tenantId: fx.tenantId, requestId } },
      select: { id: true },
    });
    expect(doc).not.toBeNull();

    const results = await Promise.all([
      call(stockOutVoid as never, `/api/inventory/stock-out/${doc!.id}/void`, { reason: 'test' }, doc!.id),
      call(stockOutVoid as never, `/api/inventory/stock-out/${doc!.id}/void`, { reason: 'test' }, doc!.id),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const after = await prisma.inventoryBatch.findUnique({ where: { id: batch.id }, select: { currentQty: true } });
    expect(after?.currentQty).toBe(10);
    const voidMovements = await prisma.stockMovement.count({
      where: { referenceId: doc!.id, type: 'stock_out_void' },
    });
    expect(voidMovements).toBe(1);
    await prisma.stockMovement.deleteMany({ where: { referenceId: doc!.id } });
    await prisma.stockOut.delete({ where: { id: doc!.id } });
    await prisma.inventoryBatch.delete({ where: { id: batch.id } });
  });

  it('replays inbound, records the user, and rejects a duplicate invoice', async () => {
    const requestId = randomUUID();
    const invoiceNumber = `INV-${Date.now()}`;
    const body = {
      requestId,
      invoiceNumber,
      supplierId: fx.supplierId,
      branchId: fx.branchId,
      receivedDate: today,
      items: [{
        productId: fx.productE,
        unitId: fx.unitId,
        qty: 2,
        unitCost: 500,
      }],
    };
    const first = await call(inboundPost as never, '/api/inbound', body);
    const second = await call(inboundPost as never, '/api/inbound', body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.receiptId).toBe(first.body.receiptId);
    expect(second.body.replayed).toBe(true);

    const receipt = await prisma.goodsReceipt.findUnique({
      where: { tenantId_requestId: { tenantId: fx.tenantId, requestId } },
      select: { userId: true, userName: true },
    });
    expect(receipt?.userName).toBe(fx.adminName);
    const batches = await prisma.inventoryBatch.findMany({ where: { productId: fx.productE } });
    expect(batches).toHaveLength(1);
    expect(batches[0].currentQty).toBe(2);
    const branch1Pricing = await prisma.productBranch.findUnique({
      where: {
        tenantId_branchId_productId: {
          tenantId: fx.tenantId,
          branchId: fx.branchId,
          productId: fx.productE,
        },
      },
      select: { baseCost: true },
    });
    const branch2Pricing = await prisma.productBranch.findUnique({
      where: {
        tenantId_branchId_productId: {
          tenantId: fx.tenantId,
          branchId: fx.branch2Id,
          productId: fx.productE,
        },
      },
      select: { baseCost: true },
    });
    const masterPricing = await prisma.product.findUnique({
      where: { id: fx.productE },
      select: { baseCost: true },
    });
    expect(Number(branch1Pricing?.baseCost)).toBe(500);
    expect(Number(branch2Pricing?.baseCost)).toBe(900);
    expect(Number(masterPricing?.baseCost)).toBe(300);

    const duplicate = await call(inboundPost as never, '/api/inbound', {
      ...body,
      requestId: randomUUID(),
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('DUPLICATE_INVOICE');

    const crossBranch = await call(inboundPost as never, '/api/inbound', {
      ...body,
      requestId: randomUUID(),
      invoiceNumber: `CROSS-${requestId}`,
      branchId: fx.branch2Id,
    });
    expect(crossBranch.status).toBe(403);

    const tooMany = await call(inboundPost as never, '/api/inbound', {
      ...body,
      requestId: randomUUID(),
      invoiceNumber: `BIG-${requestId}`,
      items: Array.from({ length: 501 }, () => ({
        productId: 'UNKNOWN-PRODUCT',
        unitId: fx.unitId,
        qty: 1,
        unitCost: 500,
      })),
    });
    expect(tooMany.status).toBe(400);
    expect(String(tooMany.body.error)).toContain('Maksimal 500 baris');
  });

  it('scopes receipt history to the branch and to admin/owner only', async () => {
    const cashier = await receiptsRequest(fx.cashierToken);
    expect(cashier.status).toBe(403);

    const adminAll = await receiptsRequest(fx.token, 'branchId=all');
    expect(adminAll.status).toBe(403);

    const adminOwn = await receiptsRequest(fx.token);
    expect(adminOwn.status).toBe(200);

    const ownerAll = await receiptsRequest(fx.ownerToken, 'branchId=all');
    expect(ownerAll.status).toBe(200);
    expect(Array.isArray(ownerAll.body.data)).toBe(true);
  });

  it('replays a transfer and voids it idempotently', async () => {
    const requestId = randomUUID();
    const body = {
      requestId,
      toBranchId: fx.branch2Id,
      transferDate: today,
      rows: [{ batchId: fx.batchB, qty: 3 }],
    };
    const first = await call(transferPost as never, '/api/inventory/transfer', body, 'unused', fx.ownerToken);
    const second = await call(transferPost as never, '/api/inventory/transfer', body, 'unused', fx.ownerToken);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.documentNumber).toBe(first.body.documentNumber);
    expect(second.body.replayed).toBe(true);

    const adminDenied = await call(
      transferPost as never,
      '/api/inventory/transfer',
      { ...body, requestId: randomUUID() },
    );
    expect(adminDenied.status).toBe(403);

    const doc = await prisma.stockTransfer.findUnique({
      where: { tenantId_requestId: { tenantId: fx.tenantId, requestId } },
      select: { id: true },
    });
    const source = await prisma.inventoryBatch.findUnique({ where: { id: fx.batchB }, select: { currentQty: true } });
    const destination = await prisma.inventoryBatch.findFirst({
      where: { productId: fx.productB, branchId: fx.branch2Id },
      select: { currentQty: true },
    });
    expect(source?.currentQty).toBe(7);
    expect(destination?.currentQty).toBe(3);

    // Void is allowed from the destination branch too (owner switched branch).
    const voided = await call(
      transferVoid as never,
      `/api/inventory/transfer/${doc!.id}/void`,
      { reason: 'test' },
      doc!.id,
      fx.owner2Token,
      fx.branch2Id,
    );
    const voidedAgain = await call(transferVoid as never, `/api/inventory/transfer/${doc!.id}/void`, { reason: 'test' }, doc!.id, fx.ownerToken);
    expect(voided.status).toBe(200);
    expect(voidedAgain.status).toBe(200);
    expect(voidedAgain.body.replayed).toBe(true);
    const restored = await prisma.inventoryBatch.findUnique({ where: { id: fx.batchB }, select: { currentQty: true } });
    expect(restored?.currentQty).toBe(10);
  });

  it('replays an opening stock and voids it idempotently', async () => {
    await prisma.productBranch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branch2Id,
        productId: fx.productC,
        baseCost: 2000,
        basePrice: 4000,
      },
    });
    const requestId = randomUUID();
    const body = {
      requestId,
      stockDate: today,
      rows: [{ productId: fx.productC, qty: 5, unitCost: 1000 }],
    };
    const first = await call(openingPost as never, '/api/inventory/opening', body);
    const second = await call(openingPost as never, '/api/inventory/opening', body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.documentNumber).toBe(first.body.documentNumber);
    expect(second.body.replayed).toBe(true);

    const batches = await prisma.inventoryBatch.findMany({ where: { productId: fx.productC } });
    expect(batches).toHaveLength(1);
    expect(batches[0].currentQty).toBe(5);
    const productC = await prisma.product.findUnique({
      where: { id: fx.productC },
      select: { baseCost: true },
    });
    expect(Number(productC?.baseCost)).toBe(500);
    const branchPricing = await prisma.productBranch.findUnique({
      where: {
        tenantId_branchId_productId: {
          tenantId: fx.tenantId,
          branchId: fx.branchId,
          productId: fx.productC,
        },
      },
      select: { baseCost: true },
    });
    expect(Number(branchPricing?.baseCost)).toBe(1000);
    const otherBranchPricing = await prisma.productBranch.findUnique({
      where: {
        tenantId_branchId_productId: {
          tenantId: fx.tenantId,
          branchId: fx.branch2Id,
          productId: fx.productC,
        },
      },
      select: { baseCost: true, basePrice: true },
    });
    expect(Number(otherBranchPricing?.baseCost)).toBe(2000);
    expect(Number(otherBranchPricing?.basePrice)).toBe(4000);

    const doc = await prisma.openingStock.findUnique({
      where: { tenantId_requestId: { tenantId: fx.tenantId, requestId } },
      select: { id: true },
    });
    const voided = await call(openingVoid as never, `/api/inventory/opening/${doc!.id}/void`, { reason: 'test' }, doc!.id);
    const voidedAgain = await call(openingVoid as never, `/api/inventory/opening/${doc!.id}/void`, { reason: 'test' }, doc!.id);
    expect(voided.status).toBe(200);
    expect(voidedAgain.status).toBe(200);
    expect(voidedAgain.body.replayed).toBe(true);
    const after = await prisma.inventoryBatch.findUnique({ where: { id: batches[0].id } });
    expect(after?.deletedAt).not.toBeNull();
  });

  it('replays a stock count and voids it idempotently', async () => {
    const requestId = randomUUID();
    const body = {
      requestId,
      countedDate: today,
      rows: [{
        productId: fx.productD,
        batchId: fx.batchD,
        systemQty: 10,
        physicalQty: 8,
        reason: 'opname_mismatch',
      }],
    };
    const first = await call(stockCountPost as never, '/api/inventory/stock-count', body);
    const second = await call(stockCountPost as never, '/api/inventory/stock-count', body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.documentNumber).toBe(first.body.documentNumber);
    expect(second.body.replayed).toBe(true);

    const adjusted = await prisma.inventoryBatch.findUnique({ where: { id: fx.batchD }, select: { currentQty: true } });
    expect(adjusted?.currentQty).toBe(8);
    const doc = await prisma.stockCount.findUnique({
      where: { tenantId_requestId: { tenantId: fx.tenantId, requestId } },
      select: { id: true },
    });
    const voided = await call(stockCountVoid as never, `/api/inventory/stock-count/${doc!.id}/void`, { reason: 'test' }, doc!.id);
    const voidedAgain = await call(stockCountVoid as never, `/api/inventory/stock-count/${doc!.id}/void`, { reason: 'test' }, doc!.id);
    expect(voided.status).toBe(200);
    expect(voidedAgain.status).toBe(200);
    const restored = await prisma.inventoryBatch.findUnique({ where: { id: fx.batchD }, select: { currentQty: true } });
    expect(restored?.currentQty).toBe(10);
  });

  it('sets an HttpOnly cookie that authenticates without a bearer token', async () => {
    const login = await loginPost(new NextRequest('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fx.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fx.adminEmail, password: 'admin123' }),
    }));
    expect(login.status).toBe(200);
    const body = await login.json();
    expect(body.sessionToken).toBeUndefined();
    const setCookie = login.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('pos_session=');
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');

    const cookie = setCookie.split(';')[0];
    const reportRequest = new NextRequest(
      'http://localhost/api/reports/inventory?from=2026-12-01&to=2026-12-31',
      {
        headers: {
          cookie,
          'x-tenant-id': fx.tenantId,
          'x-branch-id': fx.branchId,
          'x-device-id': fx.deviceId,
        },
      },
    );
    const report = await reportGet(reportRequest);
    expect(report.status).toBe(200);

    const logout = await logoutPost();
    expect((logout.headers.get('set-cookie') ?? '').toLowerCase()).toContain('max-age=0');
  });

  it('limits all-branch inventory reports to owner', async () => {
    const query = 'from=2026-12-01&to=2026-12-31';
    const adminAll = await reportRequest(fx.token, `${query}&branchId=all`);
    expect(adminAll.status).toBe(403);

    const ownerAll = await reportRequest(fx.ownerToken, `${query}&branchId=all`);
    expect(ownerAll.status).toBe(200);
    const productIds = ownerAll.body.rows.map((row: { productId: string }) => row.productId);
    expect(productIds).toContain(fx.productA);
    expect(productIds).toContain(fx.productC);
  });
});
