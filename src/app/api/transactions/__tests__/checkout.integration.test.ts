import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { POST as transactionsPost } from '../../transactions/route';
import { GET as recentGet } from '../../transactions/recent/route';

const run = process.env.RUN_DB_TESTS === '1';
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const TEST_IP = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

function headersFor(
  ctx: { tenantId: string; branchId: string; deviceId: string },
  token: string,
) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'x-tenant-id': ctx.tenantId,
    'x-branch-id': ctx.branchId,
    'x-device-id': ctx.deviceId,
    'x-forwarded-for': TEST_IP,
  };
}

interface Fixture {
  tenantId: string;
  branchId: string;
  deviceId: string;
  cashierId: string;
  token: string;
}

let fx: Fixture;

async function createProductWithBatch(input: {
  sku: string;
  name: string;
  price: number;
  qty: number;
  expiryDate?: Date | null;
  isBlocked?: boolean;
  baseUnitId?: string | null;
}) {
  const product = await prisma.product.create({
    data: {
      tenantId: fx.tenantId,
      sku: input.sku,
      name: input.name,
      itemType: 'INV',
      defaultPrice: input.price,
      basePrice: input.price,
      baseCost: 500,
      baseUnitId: input.baseUnitId ?? null,
    },
  });
  const batch = await prisma.inventoryBatch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      productId: product.id,
      batchNumber: `B-${input.sku}`,
      receivedDate: new Date(),
      expiryDate: input.expiryDate ?? null,
      unitCost: 500,
      initialQty: input.qty,
      currentQty: input.qty,
      isBlocked: input.isBlocked ?? false,
    },
  });
  return { product, batch };
}

function saleRequest(body: unknown) {
  return new NextRequest('http://localhost/api/transactions', {
    method: 'POST',
    headers: headersFor(fx, fx.token),
    body: JSON.stringify(body),
  });
}

const runDb = run && !!process.env.JWT_SECRET;

describe.skipIf(!runDb)('REST checkout integration', () => {
  beforeAll(async () => {
    const suffix = Date.now().toString(36).toUpperCase();
    const tenant = await prisma.tenant.create({
      data: { name: `Checkout Test ${suffix}`, code: `CT${suffix.slice(-10)}` },
    });
    const branch = await prisma.branch.create({
      data: {
        tenantId: tenant.id,
        code: `BR${suffix.slice(-8)}`,
        name: `Checkout Branch ${suffix}`,
      },
    });
    const device = await prisma.device.create({
      data: {
        tenantId: tenant.id,
        branchId: branch.id,
        name: `Checkout Device ${suffix}`,
      },
    });
    const cashier = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        branchId: branch.id,
        name: `Checkout Kasir ${suffix}`,
        role: 'kasir',
        pinHash: 'test-only-hash',
        isActive: true,
      },
    });
    const token = await signToken({
      tenantId: tenant.id,
      branchId: branch.id,
      deviceId: device.id,
      role: 'kasir',
      userId: cashier.id,
      userName: cashier.name,
    });
    fx = {
      tenantId: tenant.id,
      branchId: branch.id,
      deviceId: device.id,
      cashierId: cashier.id,
      token,
    };
  });

  afterAll(async () => {
    if (!fx?.tenantId) return;
    const transactions = await prisma.transaction.findMany({
      where: { tenantId: fx.tenantId },
      select: { id: true, items: { select: { id: true } } },
    });
    const txIds = transactions.map((t) => t.id);
    const itemIds = transactions.flatMap((t) => t.items.map((i) => i.id));
    await prisma.transactionItemBatch.deleteMany({
      where: { transactionItemId: { in: itemIds } },
    });
    await prisma.transactionItem.deleteMany({ where: { transactionId: { in: txIds } } });
    await prisma.transaction.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.stockMovement.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.inventoryBatch.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.unitConversion.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.priceTier.deleteMany({ where: { product: { tenantId: fx.tenantId } } });
    await prisma.customer.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.customerGroup.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.product.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.unit.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.device.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.user.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.tenant.delete({ where: { id: fx.tenantId } }).catch(() => {});
  });

  it('POST /api/transactions creates a posted sale, deducts FEFO batches, records a sale movement, and stores cashReceived', async () => {
    const { product, batch } = await createProductWithBatch({
      sku: `SALE-${Date.now()}`,
      name: 'Sale Product',
      price: 12000,
      qty: 10,
    });
    const id = randomUUID();
    const res = await transactionsPost(
      saleRequest({
        id,
        paymentMethod: 'tunai',
        cashReceived: 15000,
        expectedTotal: 12000,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 12000 }],
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(201);
    expect(json).toMatchObject({
      id,
      receiptNumber: `RCP-${id.slice(0, 8).toUpperCase()}`,
      totalAmount: 12000,
      discountAmount: 0,
      roundingAmount: 0,
      paymentMethod: 'tunai',
      cashReceived: 15000,
      change: 3000,
      status: 'posted',
      replayed: false,
    });

    const updatedBatch = await prisma.inventoryBatch.findUnique({ where: { id: batch.id } });
    expect(updatedBatch?.currentQty).toBe(9);
    const saved = await prisma.transaction.findUnique({
      where: { id },
      include: { items: { include: { batchesApplied: true } } },
    });
    expect(Number(saved?.cashReceived)).toBe(15000);
    expect(saved?.items[0].batchesApplied[0].qtyDeducted).toBe(1);
    const movement = await prisma.stockMovement.findFirst({
      where: { tenantId: fx.tenantId, referenceId: id, type: 'sale' },
    });
    expect(movement).toMatchObject({ qtyDelta: -1, referenceNumber: `RCP-${id.slice(0, 8).toUpperCase()}` });
  });

  it('accepts legacy defaultPrice when basePrice is still zero', async () => {
    const product = await prisma.product.create({
      data: {
        tenantId: fx.tenantId,
        sku: `LEGP-${Date.now()}`,
        name: 'Legacy Price Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 0,
        baseCost: 500,
      },
    });
    await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        productId: product.id,
        batchNumber: `LEGP-${Date.now()}`,
        receivedDate: new Date(),
        unitCost: 500,
        initialQty: 5,
        currentQty: 5,
      },
    });
    const id = randomUUID();
    const res = await transactionsPost(
      saleRequest({
        id,
        paymentMethod: 'tunai',
        cashReceived: 1000,
        expectedTotal: 1000,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 1000 }],
      }),
    );
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(201);
    expect(json.totalAmount).toBe(1000);
  });

  it('same transaction id replays without deducting stock twice', async () => {
    const { product, batch } = await createProductWithBatch({
      sku: `IDEM-${Date.now()}`,
      name: 'Idempotent Product',
      price: 5000,
      qty: 5,
    });
    const id = randomUUID();
    const body = {
      id,
      paymentMethod: 'tunai',
      cashReceived: 5000,
      expectedTotal: 5000,
      items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 5000 }],
    };
    const first = await transactionsPost(saleRequest(body));
    expect(first.status).toBe(201);
    const second = await transactionsPost(saleRequest(body));
    const secondJson = await second.json();
    expect(second.status).toBe(200);
    expect(secondJson).toMatchObject({ id, replayed: true, totalAmount: 5000 });

    const updatedBatch = await prisma.inventoryBatch.findUnique({ where: { id: batch.id } });
    expect(updatedBatch?.currentQty).toBe(4);
    expect(await prisma.transaction.count({ where: { id, tenantId: fx.tenantId } })).toBe(1);
  });

  it('concurrent retries with the same id replay one sale without double deduction', async () => {
    const { product, batch } = await createProductWithBatch({
      sku: `RACEID-${Date.now()}`,
      name: 'Concurrent Idempotent Product',
      price: 5000,
      qty: 5,
    });
    const id = randomUUID();
    const body = {
      id,
      paymentMethod: 'tunai',
      cashReceived: 5000,
      expectedTotal: 5000,
      items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 5000 }],
    };
    const responses = await Promise.all([
      transactionsPost(saleRequest(body)),
      transactionsPost(saleRequest(body)),
    ]);
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 201]);
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(bodies.every((json) => json.id === id && json.totalAmount === 5000)).toBe(true);
    expect(bodies.filter((json) => json.replayed === true)).toHaveLength(1);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: batch.id } }))?.currentQty).toBe(4);
    expect(await prisma.transaction.count({ where: { id, tenantId: fx.tenantId } })).toBe(1);
  });

  it('insufficient stock returns 409 and leaves batches and transactions unchanged', async () => {
    const { product, batch } = await createProductWithBatch({
      sku: `SHORT-${Date.now()}`,
      name: 'Short Product',
      price: 4000,
      qty: 1,
    });
    const id = randomUUID();
    const res = await transactionsPost(
      saleRequest({
        id,
        paymentMethod: 'tunai',
        cashReceived: 8000,
        expectedTotal: 8000,
        items: [{ productId: product.id, unitId: null, quantity: 2, sellingPrice: 4000 }],
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.code).toBe('INSUFFICIENT_STOCK');
    expect(await prisma.transaction.findUnique({ where: { id } })).toBeNull();
    expect((await prisma.inventoryBatch.findUnique({ where: { id: batch.id } }))?.currentQty).toBe(1);
  });

  it('expired and blocked batches are not sold; valid FEFO batch is used', async () => {
    const valid = await createProductWithBatch({
      sku: `VALID-${Date.now()}`,
      name: 'Valid Product',
      price: 3000,
      qty: 5,
    });
    const { product, batch: validBatch } = valid;
    const expiredBatch = await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        productId: product.id,
        batchNumber: 'EXPIRED',
        receivedDate: new Date(),
        expiryDate: new Date('2020-01-01T00:00:00+07:00'),
        unitCost: 500,
        initialQty: 10,
        currentQty: 10,
      },
    });
    const blockedBatch = await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        productId: product.id,
        batchNumber: 'BLOCKED',
        receivedDate: new Date(),
        expiryDate: null,
        unitCost: 500,
        initialQty: 10,
        currentQty: 10,
        isBlocked: true,
      },
    });
    const sale = await transactionsPost(
      saleRequest({
        id: randomUUID(),
        paymentMethod: 'tunai',
        cashReceived: 6000,
        expectedTotal: 6000,
        items: [{ productId: product.id, unitId: null, quantity: 2, sellingPrice: 3000 }],
      }),
    );
    expect(sale.status).toBe(201);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: validBatch.id } }))?.currentQty).toBe(3);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: expiredBatch.id } }))?.currentQty).toBe(10);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: blockedBatch.id } }))?.currentQty).toBe(10);

    const expiredOnly = await createProductWithBatch({
      sku: `EXPONLY-${Date.now()}`,
      name: 'Expired Only Product',
      price: 3000,
      qty: 5,
      expiryDate: new Date('2020-01-01T00:00:00+07:00'),
    });
    const rejected = await transactionsPost(
      saleRequest({
        id: randomUUID(),
        paymentMethod: 'tunai',
        cashReceived: 3000,
        expectedTotal: 3000,
        items: [{ productId: expiredOnly.product.id, unitId: null, quantity: 1, sellingPrice: 3000 }],
      }),
    );
    expect(rejected.status).toBe(409);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: expiredOnly.batch.id } }))?.currentQty).toBe(5);
  });

  it('concurrent checkouts of the last unit do not oversell', async () => {
    const { product, batch } = await createProductWithBatch({
      sku: `RACE-${Date.now()}`,
      name: 'Race Product',
      price: 1000,
      qty: 1,
    });
    const makeBody = () => ({
      id: randomUUID(),
      paymentMethod: 'tunai',
      cashReceived: 1000,
      expectedTotal: 1000,
      items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 1000 }],
    });
    const responses = await Promise.all([
      transactionsPost(saleRequest(makeBody())),
      transactionsPost(saleRequest(makeBody())),
    ]);
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: batch.id } }))?.currentQty).toBe(0);
  });

  it('stale sellingPrice or expectedTotal returns 409 without a transaction', async () => {
    const { product } = await createProductWithBatch({
      sku: `STALE-${Date.now()}`,
      name: 'Stale Product',
      price: 1000,
      qty: 5,
    });
    const priceId = randomUUID();
    const priceRes = await transactionsPost(
      saleRequest({
        id: priceId,
        paymentMethod: 'tunai',
        cashReceived: 900,
        expectedTotal: 900,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 900 }],
      }),
    );
    const priceJson = await priceRes.json();
    expect(priceRes.status).toBe(409);
    expect(priceJson.code).toBe('PRICE_CHANGED');
    expect(await prisma.transaction.findUnique({ where: { id: priceId } })).toBeNull();

    const totalId = randomUUID();
    const totalRes = await transactionsPost(
      saleRequest({
        id: totalId,
        paymentMethod: 'tunai',
        cashReceived: 1100,
        expectedTotal: 1100,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 1000 }],
      }),
    );
    const totalJson = await totalRes.json();
    expect(totalRes.status).toBe(409);
    expect(totalJson.code).toBe('TOTAL_MISMATCH');
    expect(await prisma.transaction.findUnique({ where: { id: totalId } })).toBeNull();
  });

  it('cash shortfall returns 400 INSUFFICIENT_CASH and unknown unit returns 400; non-cash succeeds', async () => {
    const { product } = await createProductWithBatch({
      sku: `PAY-${Date.now()}`,
      name: 'Pay Product',
      price: 10000,
      qty: 5,
    });
    const cashRes = await transactionsPost(
      saleRequest({
        id: randomUUID(),
        paymentMethod: 'tunai',
        cashReceived: 5000,
        expectedTotal: 10000,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 10000 }],
      }),
    );
    expect(cashRes.status).toBe(400);
    expect((await cashRes.json()).code).toBe('INSUFFICIENT_CASH');

    const badUnitRes = await transactionsPost(
      saleRequest({
        id: randomUUID(),
        paymentMethod: 'tunai',
        cashReceived: 10000,
        expectedTotal: 10000,
        items: [{ productId: product.id, unitId: randomUUID(), quantity: 1, sellingPrice: 10000 }],
      }),
    );
    expect(badUnitRes.status).toBe(400);

    const qrisId = randomUUID();
    const qrisRes = await transactionsPost(
      saleRequest({
        id: qrisId,
        paymentMethod: 'qris',
        expectedTotal: 20000,
        items: [{ productId: product.id, unitId: null, quantity: 2, sellingPrice: 10000 }],
      }),
    );
    const qrisJson = await qrisRes.json();
    expect(qrisRes.status).toBe(201);
    expect(qrisJson.cashReceived).toBe(20000);
    expect(qrisJson.change).toBe(0);
    expect(Number((await prisma.transaction.findUnique({ where: { id: qrisId } }))?.cashReceived)).toBe(20000);
  });

  it('sale using unit conversion deducts base quantity and snapshots unitFactor', async () => {
    const baseUnit = await prisma.unit.create({
      data: { tenantId: fx.tenantId, code: `PCS-${Date.now()}`, name: 'Pcs' },
    });
    const boxUnit = await prisma.unit.create({
      data: { tenantId: fx.tenantId, code: `DUS-${Date.now()}`, name: 'Dus' },
    });
    const { product, batch } = await createProductWithBatch({
      sku: `UNIT-${Date.now()}`,
      name: 'Unit Product',
      price: 12000,
      qty: 24,
      baseUnitId: baseUnit.id,
    });
    await prisma.unitConversion.create({
      data: {
        tenantId: fx.tenantId,
        productId: product.id,
        unitId: boxUnit.id,
        conversionFactor: 12,
        unitCost: 6000,
      },
    });
    const id = randomUUID();
    const res = await transactionsPost(
      saleRequest({
        id,
        paymentMethod: 'tunai',
        cashReceived: 24000,
        expectedTotal: 24000,
        items: [{ productId: product.id, unitId: boxUnit.id, quantity: 2, sellingPrice: 12000 }],
      }),
    );
    expect(res.status).toBe(201);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: batch.id } }))?.currentQty).toBe(0);
    const item = await prisma.transactionItem.findFirst({ where: { transactionId: id } });
    expect(item?.unitId).toBe(boxUnit.id);
    expect(item?.unitFactor).toBe(12);
  });

  it('GET /api/transactions/recent returns only posted device sales with items and exact todayCount', async () => {
    const { product } = await createProductWithBatch({
      sku: `RECENT-${Date.now()}`,
      name: 'Recent Product',
      price: 2500,
      qty: 10,
    });
    const isolatedDevice = await prisma.device.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        name: `Recent Device ${Date.now()}`,
      },
    });
    const isolatedToken = await signToken({
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      deviceId: isolatedDevice.id,
      role: 'kasir',
      userId: fx.cashierId,
      userName: 'Recent Kasir',
    });
    const isolatedHeaders = headersFor(
      { tenantId: fx.tenantId, branchId: fx.branchId, deviceId: isolatedDevice.id },
      isolatedToken,
    );
    const postedId = randomUUID();
    const postedRes = await transactionsPost(
      new NextRequest('http://localhost/api/transactions', {
        method: 'POST',
        headers: isolatedHeaders,
        body: JSON.stringify({
          id: postedId,
          paymentMethod: 'tunai',
          cashReceived: 5000,
          expectedTotal: 5000,
          items: [{ productId: product.id, unitId: null, quantity: 2, sellingPrice: 2500 }],
        }),
      }),
    );
    expect(postedRes.status).toBe(201);

    const voidId = randomUUID();
    await prisma.transaction.create({
      data: {
        id: voidId,
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        deviceId: fx.deviceId,
        receiptNumber: `RCP-${voidId.slice(0, 8).toUpperCase()}`,
        totalAmount: 2500,
        paymentMethod: 'tunai',
        status: 'void',
      },
    });
    const otherDevice = await prisma.device.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        name: `Other Device ${Date.now()}`,
      },
    });
    const otherId = randomUUID();
    await prisma.transaction.create({
      data: {
        id: otherId,
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        deviceId: otherDevice.id,
        receiptNumber: `RCP-${otherId.slice(0, 8).toUpperCase()}`,
        totalAmount: 2500,
        paymentMethod: 'tunai',
        status: 'posted',
      },
    });

    const res = await recentGet(
      new NextRequest('http://localhost/api/transactions/recent', { headers: isolatedHeaders }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    const ids = json.data.map((row: { id: string }) => row.id);
    expect(ids).toEqual([postedId]);
    expect(ids).not.toContain(voidId);
    expect(ids).not.toContain(otherId);
    const posted = json.data.find((row: { id: string }) => row.id === postedId);
    expect(posted.items[0]).toMatchObject({ name: 'Recent Product', quantity: 2, sellingPrice: 2500 });
    expect(posted.cashReceived).toBe(5000);
    expect(json.todayCount).toBe(1);
    expect(json.data.every((row: { status: string }) => row.status === 'posted')).toBe(true);
  });

  it('recent sales fall back to totalAmount when legacy cashReceived is null', async () => {
    const device = await prisma.device.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        name: `Legacy Device ${Date.now()}`,
      },
    });
    const token = await signToken({
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      deviceId: device.id,
      role: 'kasir',
      userId: fx.cashierId,
      userName: 'Legacy Kasir',
    });
    const legacyId = randomUUID();
    await prisma.transaction.create({
      data: {
        id: legacyId,
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        deviceId: device.id,
        receiptNumber: `RCP-${legacyId.slice(0, 8).toUpperCase()}`,
        totalAmount: 2750,
        paymentMethod: 'tunai',
        cashReceived: null,
        transactionDate: new Date(),
        status: 'posted',
      },
    });
    const res = await recentGet(
      new NextRequest('http://localhost/api/transactions/recent', {
        headers: headersFor(
          { tenantId: fx.tenantId, branchId: fx.branchId, deviceId: device.id },
          token,
        ),
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.todayCount).toBe(1);
    expect(json.data).toHaveLength(1);
    expect(json.data[0]).toMatchObject({ id: legacyId, cashReceived: 2750, totalAmount: 2750 });
  });

  it('checkout isolates stock by branch and rejects other-tenant products/customers and id collisions', async () => {
    const { product, batch } = await createProductWithBatch({
      sku: `ISO-${Date.now()}`,
      name: 'Isolated Product',
      price: 3000,
      qty: 5,
    });
    const otherBranch = await prisma.branch.create({
      data: {
        tenantId: fx.tenantId,
        code: `OB${Date.now().toString(36).slice(-8).toUpperCase()}`,
        name: 'Other Branch',
      },
    });
    const otherBranchBatch = await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: otherBranch.id,
        productId: product.id,
        batchNumber: 'OTHER-BRANCH',
        receivedDate: new Date(),
        unitCost: 500,
        initialQty: 3,
        currentQty: 3,
      },
    });
    const saleId = randomUUID();
    const saleRes = await transactionsPost(
      saleRequest({
        id: saleId,
        paymentMethod: 'tunai',
        cashReceived: 3000,
        expectedTotal: 3000,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 3000 }],
      }),
    );
    expect(saleRes.status).toBe(201);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: batch.id } }))?.currentQty).toBe(4);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: otherBranchBatch.id } }))?.currentQty).toBe(3);

    const otherBranchOnly = await prisma.product.create({
      data: {
        tenantId: fx.tenantId,
        sku: `OBO-${Date.now()}`,
        name: 'Other Branch Only',
        itemType: 'INV',
        defaultPrice: 2000,
        basePrice: 2000,
        baseCost: 500,
        priceScheme: 'SINGLE',
      },
    });
    await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: otherBranch.id,
        productId: otherBranchOnly.id,
        batchNumber: 'OBO',
        receivedDate: new Date(),
        unitCost: 500,
        initialQty: 2,
        currentQty: 2,
      },
    });
    const crossBranchRes = await transactionsPost(
      saleRequest({
        id: randomUUID(),
        paymentMethod: 'tunai',
        cashReceived: 2000,
        expectedTotal: 2000,
        items: [{ productId: otherBranchOnly.id, unitId: null, quantity: 1, sellingPrice: 2000 }],
      }),
    );
    expect(crossBranchRes.status).toBe(409);
    expect((await crossBranchRes.json()).code).toBe('INSUFFICIENT_STOCK');

    const otherTenant = await prisma.tenant.create({
      data: { name: `Other Tenant ${Date.now()}`, code: `OT${Date.now().toString(36).slice(-8).toUpperCase()}` },
    });
    const otherProduct = await prisma.product.create({
      data: {
        tenantId: otherTenant.id,
        sku: `OTP-${Date.now()}`,
        name: 'Other Tenant Product',
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        baseCost: 100,
        priceScheme: 'SINGLE',
      },
    });
    const otherGroup = await prisma.customerGroup.create({
      data: {
        tenantId: otherTenant.id,
        code: 'OTG1',
        name: 'Other Tenant Group',
        discount: 0,
        priceLevel: 1,
      },
    });
    const otherCustomer = await prisma.customer.create({
      data: {
        tenantId: otherTenant.id,
        code: 'OTC1',
        name: 'Other Tenant Customer',
        phone: '081234567890',
        customerGroupId: otherGroup.id,
      },
    });
    const wrongProductRes = await transactionsPost(
      saleRequest({
        id: randomUUID(),
        paymentMethod: 'tunai',
        cashReceived: 1000,
        expectedTotal: 1000,
        items: [{ productId: otherProduct.id, unitId: null, quantity: 1, sellingPrice: 1000 }],
      }),
    );
    expect(wrongProductRes.status).toBe(404);
    expect((await wrongProductRes.json()).code).toBe('PRODUCT_NOT_FOUND');
    const wrongCustomerRes = await transactionsPost(
      saleRequest({
        id: randomUUID(),
        customerId: otherCustomer.id,
        paymentMethod: 'tunai',
        cashReceived: 3000,
        expectedTotal: 3000,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 3000 }],
      }),
    );
    expect(wrongCustomerRes.status).toBe(404);
    expect((await wrongCustomerRes.json()).code).toBe('CUSTOMER_NOT_FOUND');

    const conflictId = randomUUID();
    await prisma.transaction.create({
      data: {
        id: conflictId,
        tenantId: fx.tenantId,
        branchId: otherBranch.id,
        deviceId: fx.deviceId,
        receiptNumber: `RCP-${conflictId.slice(0, 8).toUpperCase()}`,
        totalAmount: 1000,
        paymentMethod: 'tunai',
        status: 'posted',
      },
    });
    const conflictRes = await transactionsPost(
      saleRequest({
        id: conflictId,
        paymentMethod: 'tunai',
        cashReceived: 3000,
        expectedTotal: 3000,
        items: [{ productId: product.id, unitId: null, quantity: 1, sellingPrice: 3000 }],
      }),
    );
    expect(conflictRes.status).toBe(409);
    expect((await conflictRes.json()).code).toBe('TRANSACTION_CONFLICT');
    expect((await prisma.inventoryBatch.findUnique({ where: { id: batch.id } }))?.currentQty).toBe(4);

    await prisma.customer.delete({ where: { id: otherCustomer.id } });
    await prisma.customerGroup.delete({ where: { id: otherGroup.id } });
    await prisma.product.delete({ where: { id: otherProduct.id } });
    await prisma.tenant.delete({ where: { id: otherTenant.id } });
  });
});
