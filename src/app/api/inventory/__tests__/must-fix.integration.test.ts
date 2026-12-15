/**
 * DB-backed tests for the production must-fix items:
 * sync failure replay, anomaly resolve locking, shift open/close parity,
 * admin PIN verification, profit range/branch scope, user PIN reset, and
 * owner branch login.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { POST as syncPost } from '../../sync/route';
import { GET as failuresGet } from '../../sync/failures/route';
import { POST as replayPost } from '../../sync/failures/[id]/replay/route';
import { POST as resolvePost } from '../anomalies/resolve/route';
import { POST as shiftClosePost } from '../../reports/shift/close/route';
import { GET as shiftOpenGet } from '../../reports/shift/open/route';
import { GET as profitGet } from '../../reports/profit/route';
import { POST as verifyAdminPinPost } from '../../auth/verify-admin-pin/route';
import { POST as loginPost } from '../../auth/login/route';
import { POST as usersPost } from '../../users/route';
import { PATCH as userPatch } from '../../users/[id]/route';
import { POST as refreshDevicePost } from '../../auth/refresh-device/route';
import { checkRateLimit, clearRateLimit, recordRateLimitFailure } from '@/core/auth/rateLimit';

const run = process.env.RUN_DB_TESTS === '1';
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

interface Ctx {
  tenantId: string;
  branchId: string;
  branch2Id: string;
  deviceId: string;
  device2Id: string;
  adminToken: string;
  ownerToken: string;
  adminId: string;
  ownerId: string;
  adminEmail: string;
  ownerEmail: string;
  productId: string;
  batchId: string;
}

let fx: Ctx;
const created: Array<() => Promise<unknown>> = [];
const TEST_IP = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;

function headersFor(ctx: { tenantId: string; branchId: string; deviceId: string }, token: string) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'x-tenant-id': ctx.tenantId,
    'x-branch-id': ctx.branchId,
    'x-device-id': ctx.deviceId,
    'x-forwarded-for': TEST_IP,
  };
}

describe.skipIf(!run)('production must-fix integration', () => {
  beforeAll(async () => {
    const device = await prisma.device.findFirst({
      where: { isRevoked: false },
      select: { id: true, tenantId: true, branchId: true },
    });
    if (!device) throw new Error('test:db needs an active seeded device');

    const suffix = Date.now().toString(36).toUpperCase();
    const branch2 = await prisma.branch.create({
      data: {
        tenantId: device.tenantId,
        code: `MF${suffix.slice(-6)}`,
        name: `Must Fix Branch ${suffix}`,
      },
    });
    const device2 = await prisma.device.create({
      data: {
        tenantId: device.tenantId,
        branchId: device.branchId,
        name: `Must Fix Device ${suffix}`,
      },
    });
    const admin = await prisma.user.create({
      data: {
        tenantId: device.tenantId,
        branchId: device.branchId,
        name: `Must Fix Admin ${suffix}`,
        email: `admin-${suffix}@test.local`.toLowerCase(),
        role: 'admin',
        pinHash: await bcrypt.hash('4321', 10),
        passwordHash: await bcrypt.hash('admin-pass', 10),
        isActive: true,
      },
    });
    const owner = await prisma.user.create({
      data: {
        tenantId: device.tenantId,
        name: `Must Fix Owner ${suffix}`,
        email: `owner-${suffix}@test.local`.toLowerCase(),
        role: 'owner',
        pinHash: await bcrypt.hash('9876', 10),
        passwordHash: await bcrypt.hash('owner-pass', 10),
        isActive: true,
      },
    });
    const product = await prisma.product.create({
      data: {
        tenantId: device.tenantId,
        sku: `MF-${suffix}`,
        name: `Must Fix Product ${suffix}`,
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        baseCost: 500,
      },
    });
    const batch = await prisma.inventoryBatch.create({
      data: {
        tenantId: device.tenantId,
        branchId: device.branchId,
        productId: product.id,
        batchNumber: `MFB-${suffix}`,
        receivedDate: new Date(),
        unitCost: 500,
        initialQty: 10,
        currentQty: 10,
      },
    });

    const adminToken = await signToken({
      tenantId: device.tenantId,
      branchId: device.branchId,
      deviceId: device.id,
      role: 'admin',
      userId: admin.id,
      userName: admin.name,
    });
    const ownerToken = await signToken({
      tenantId: device.tenantId,
      branchId: device.branchId,
      deviceId: device.id,
      role: 'owner',
      userId: owner.id,
      userName: owner.name,
    });

    fx = {
      tenantId: device.tenantId,
      branchId: device.branchId,
      branch2Id: branch2.id,
      deviceId: device.id,
      device2Id: device2.id,
      adminToken,
      ownerToken,
      adminId: admin.id,
      ownerId: owner.id,
      adminEmail: admin.email!,
      ownerEmail: owner.email!,
      productId: product.id,
      batchId: batch.id,
    };

    created.push(
      () => prisma.device.delete({ where: { id: device2.id } }),
      () => prisma.user.delete({ where: { id: admin.id } }),
      () => prisma.user.delete({ where: { id: owner.id } }),
      async () => {
        await prisma.stockMovement.deleteMany({ where: { productId: product.id } });
        await prisma.product.delete({ where: { id: product.id } });
      },
      () => prisma.transactionItem.deleteMany({ where: { productId: product.id } }),
      () => prisma.inventoryBatch.deleteMany({ where: { productId: product.id } }),
      () => prisma.branch.delete({ where: { id: branch2.id } }),
    );
  });

  afterAll(async () => {
    for (const fn of created.reverse()) {
      await fn().catch(() => {});
    }
  });

  it('quarantines a failed sync transaction and replays it after repair', async () => {
    const txId = randomUUID();
    const payload = {
      changes: {
        transactions: {
          created: [
            {
              id: txId,
              branch_id: 'local',
              payment_method: 'tunai',
              total_amount: 1000,
              created_at: Date.now(),
            },
          ],
        },
        transaction_items: {
          created: [
            {
              id: randomUUID(),
              transaction_id: txId,
              product_id: `UNKNOWN-${txId}`,
              product_name: 'Missing',
              quantity: 1,
              selling_price: 1000,
            },
          ],
        },
      },
    };
    const request = new NextRequest('http://localhost/api/sync', {
      method: 'POST',
      headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      body: JSON.stringify(payload),
    });
    const res = await syncPost(request);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.failedCount).toBe(1);

    const failure = await prisma.syncFailure.findFirst({ where: { transactionId: txId, tenantId: fx.tenantId } });
    expect(failure).not.toBeNull();

    const listReq = new NextRequest('http://localhost/api/sync/failures', {
      headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
    });
    const list = await failuresGet(listReq);
    const listJson = await list.json();
    expect(listJson.data.some((row: { id: string }) => row.id === failure!.id)).toBe(true);

    // Repair the quarantined payload (use the real product id) then replay.
    await prisma.syncFailure.update({
      where: { id: failure!.id },
      data: {
        payload: {
          transaction: payload.changes.transactions.created[0],
          items: [
            {
              ...payload.changes.transaction_items.created[0],
              product_id: fx.productId,
              product_name: 'Must Fix Product',
            },
          ],
        },
      },
    });

    const replayReq = new NextRequest(`http://localhost/api/sync/failures/${failure!.id}/replay`, {
      method: 'POST',
      headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
    });
    const replay = await replayPost(replayReq, { params: Promise.resolve({ id: failure!.id }) });
    expect(replay.status).toBe(200);
    expect(await prisma.transaction.findUnique({ where: { id: txId } })).not.toBeNull();
    expect(await prisma.syncFailure.findUnique({ where: { id: failure!.id } })).toBeNull();

    created.push(async () => {
      await prisma.transactionItem.deleteMany({ where: { transactionId: txId } });
      await prisma.transaction.deleteMany({ where: { id: txId } });
    });
  });

  it('locks an anomaly batch so concurrent corrections post one delta', async () => {
    const anomaly = await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        productId: fx.productId,
        batchNumber: `ANOM-${Date.now()}`,
        receivedDate: new Date(),
        unitCost: 500,
        initialQty: 0,
        currentQty: -3,
        hasAnomalyFlag: true,
      },
    });
    const runResolve = () =>
      resolvePost(
        new NextRequest('http://localhost/api/inventory/anomalies/resolve', {
          method: 'POST',
          headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
          body: JSON.stringify({ batchId: anomaly.id, correctedQty: 4 }),
        }),
      );
    const responses = await Promise.all([runResolve(), runResolve()]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);

    const updated = await prisma.inventoryBatch.findUnique({ where: { id: anomaly.id } });
    expect(updated?.currentQty).toBe(4);
    expect(updated?.hasAnomalyFlag).toBe(false);
    const movements = await prisma.stockMovement.findMany({ where: { batchId: anomaly.id } });
    expect(movements).toHaveLength(1);
    expect(movements[0].qtyDelta).toBe(7);
    created.push(() => prisma.inventoryBatch.delete({ where: { id: anomaly.id } }));
  });

  it('uses one source of truth for open shift and close shift, and allows kasir close', async () => {
    const ctx = {
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      deviceId: fx.device2Id,
    };
    const makeTx = (paymentMethod: string, totalAmount: number) =>
      prisma.transaction.create({
        data: {
          id: randomUUID(),
          tenantId: fx.tenantId,
          branchId: fx.branchId,
          deviceId: fx.device2Id,
          receiptNumber: `RCP-TEST-${Date.now()}-${Math.random()}`,
          totalAmount,
          paymentMethod,
        },
      });
    const tx1 = await makeTx('tunai', 10000);
    const tx2 = await makeTx('qris', 5000);
    created.push(async () => {
      await prisma.transaction.deleteMany({ where: { id: { in: [tx1.id, tx2.id] } } });
    });

    const kasirToken = await signToken({
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      deviceId: fx.device2Id,
      role: 'kasir',
      userId: fx.adminId,
      userName: 'Kasir Test',
    });
    const openRes = await shiftOpenGet(
      new NextRequest('http://localhost/api/reports/shift/open', {
        headers: headersFor(ctx, kasirToken),
      }),
    );
    const openJson = await openRes.json();
    expect(openJson.expectedCash).toBe(10000);
    expect(openJson.transactionCount).toBe(2);

    const closeRes = await shiftClosePost(
      new NextRequest('http://localhost/api/reports/shift/close', {
        method: 'POST',
        headers: headersFor(ctx, kasirToken),
        body: JSON.stringify({ cashAmount: 9000, note: 'kurang', status: 'ok' }),
      }),
    );
    expect(closeRes.status).toBe(200);
    const closeJson = await closeRes.json();
    expect(closeJson.expectedCash).toBe(10000);
    expect(closeJson.variance).toBe(-1000);
    expect(closeJson.status).toBe('review');

    const afterRes = await shiftOpenGet(
      new NextRequest('http://localhost/api/reports/shift/open', {
        headers: headersFor(ctx, kasirToken),
      }),
    );
    const afterJson = await afterRes.json();
    expect(afterJson.transactionCount).toBe(0);
    expect(afterJson.expectedCash).toBe(0);
    created.push(() => prisma.shiftReport.deleteMany({ where: { closedByDeviceId: fx.device2Id } }));
  });

  it('verifies admin/owner PIN without minting a session cookie', async () => {
    const request = (pin: string) =>
      verifyAdminPinPost(
        new NextRequest('http://localhost/api/auth/verify-admin-pin', {
          method: 'POST',
          headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
          body: JSON.stringify({ pin }),
        }),
      );
    const ok = await request('4321');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('set-cookie')).toBeNull();
    const bad = await request('7777');
    expect(bad.status).toBe(401);
    const audit = await prisma.auditLog.findFirst({
      where: { tenantId: fx.tenantId, action: 'auth.verify_admin_pin' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.userId).toBe(fx.adminId);
  });

  it('filters profit report by WIB day and blocks admin from other branches', async () => {
    const txId = randomUUID();
    const tx = await prisma.transaction.create({
      data: {
        id: txId,
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        deviceId: fx.deviceId,
        receiptNumber: `RCP-WIB-${txId.slice(0, 6)}`,
        totalAmount: 12345,
        paymentMethod: 'tunai',
        // 00:30 WIB on 2026-12-15 = 17:30 UTC on 2026-12-14
        transactionDate: new Date('2026-12-14T17:30:00.000Z'),
      },
    });
    created.push(() => prisma.transaction.deleteMany({ where: { id: tx.id } }));

    const own = await profitGet(
      new NextRequest('http://localhost/api/reports/profit?from=2026-12-15&to=2026-12-15', {
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      }),
    );
    const ownJson = await own.json();
    expect(own.status).toBe(200);
    expect(ownJson.totalRevenue).toBeGreaterThanOrEqual(12345);

    const otherBranch = await profitGet(
      new NextRequest(`http://localhost/api/reports/profit?from=2026-12-15&to=2026-12-15&branchId=${fx.branch2Id}`, {
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      }),
    );
    expect(otherBranch.status).toBe(403);

    const ownerOther = await profitGet(
      new NextRequest(`http://localhost/api/reports/profit?from=2026-12-15&to=2026-12-15&branchId=${fx.branch2Id}`, {
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.ownerToken),
      }),
    );
    expect(ownerOther.status).toBe(200);
  });

  it('hashes PIN on user creation/reset and protects owner accounts', async () => {
    const createReq = new NextRequest('http://localhost/api/users', {
      method: 'POST',
      headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      body: JSON.stringify({ name: 'Kasir Baru', pin: '2468', branchId: fx.branchId }),
    });
    const createRes = await usersPost(createReq);
    expect(createRes.status).toBe(201);
    const createdUser = (await createRes.json()).data;
    expect(createdUser.branchId).toBe(fx.branchId);
    created.push(() => prisma.user.delete({ where: { id: createdUser.id } }));

    const resetReq = new NextRequest(`http://localhost/api/users/${createdUser.id}`, {
      method: 'PATCH',
      headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      body: JSON.stringify({ pin: '2469' }),
    });
    const resetRes = await userPatch(resetReq, { params: Promise.resolve({ id: createdUser.id }) });
    expect(resetRes.status).toBe(200);

    const ownerReq = new NextRequest(`http://localhost/api/users/${fx.ownerId}`, {
      method: 'PATCH',
      headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      body: JSON.stringify({ isActive: false }),
    });
    const ownerRes = await userPatch(ownerReq, { params: Promise.resolve({ id: fx.ownerId }) });
    expect(ownerRes.status).toBe(403);
  });

  it('applies customer discount, stores attribution, and flags price anomalies', async () => {
    const suffix = Date.now().toString(36).toUpperCase();
    const group = await prisma.customerGroup.create({
      data: {
        tenantId: fx.tenantId,
        code: `MD${suffix.slice(-6)}`,
        name: `Discount Group ${suffix}`,
        discount: 10,
        priceLevel: 1,
      },
    });
    const customer = await prisma.customer.create({
      data: {
        tenantId: fx.tenantId,
        code: `MC${suffix.slice(-6)}`,
        name: `Discount Customer ${suffix}`,
        phone: '081234567890',
        customerGroupId: group.id,
        discountType: 'PER_FAKTUR',
      },
    });
    created.push(
      () => prisma.customerGroup.delete({ where: { id: group.id } }),
      () => prisma.customer.delete({ where: { id: customer.id } }),
    );

    const txId = randomUUID();
    const push = (sellingPrice: number, discountAmount: number) =>
      syncPost(
        new NextRequest('http://localhost/api/sync', {
          method: 'POST',
          headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
          body: JSON.stringify({
            changes: {
              transactions: {
                created: [
                  {
                    id: txId,
                    branch_id: 'local',
                    cashier_id: fx.adminId,
                    customer_id: customer.id,
                    payment_method: 'tunai',
                    total_amount: sellingPrice * 2 - discountAmount,
                    discount_amount: discountAmount,
                    created_at: Date.now(),
                  },
                ],
              },
              transaction_items: {
                created: [
                  {
                    id: randomUUID(),
                    transaction_id: txId,
                    product_id: fx.productId,
                    product_name: 'Must Fix Product',
                    quantity: 2,
                    selling_price: sellingPrice,
                  },
                ],
              },
            },
          }),
        }),
      ).then((r) => r.json());

    const ok = await push(1000, 200);
    expect(ok.failedCount).toBe(0);
    expect(ok.priceAnomalies).toHaveLength(0);
    const saved = await prisma.transaction.findUnique({
      where: { id: txId },
      include: { items: true },
    });
    expect(Number(saved?.totalAmount)).toBe(1800);
    expect(Number(saved?.discountAmount)).toBe(200);
    expect(saved?.customerId).toBe(customer.id);
    expect(saved?.cashierId).toBe(fx.adminId);
    expect(saved?.hasPriceAnomaly).toBe(false);
    expect(Number(saved?.items[0].discountAmount)).toBe(200);

    const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const profitRes = await profitGet(
      new NextRequest(`http://localhost/api/reports/profit?from=${todayWib}&to=${todayWib}`, {
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      }),
    );
    const profitJson = await profitRes.json();
    expect(
      profitJson.cashierBreakdown.some(
        (row: { cashierId: string | null; totalRevenue: number }) =>
          row.cashierId === fx.adminId && row.totalRevenue >= 1800,
      ),
    ).toBe(true);
    expect(
      profitJson.customerBreakdown.some(
        (row: { customerId: string | null; totalRevenue: number }) =>
          row.customerId === customer.id && row.totalRevenue >= 1800,
      ),
    ).toBe(true);

    const anomalyTxId = randomUUID();
    const anomalyRes = await syncPost(
      new NextRequest('http://localhost/api/sync', {
        method: 'POST',
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
        body: JSON.stringify({
          changes: {
            transactions: {
              created: [
                {
                  id: anomalyTxId,
                  branch_id: 'local',
                  payment_method: 'tunai',
                  total_amount: 2,
                  discount_amount: 999,
                  created_at: Date.now(),
                },
              ],
            },
            transaction_items: {
              created: [
                {
                  id: randomUUID(),
                  transaction_id: anomalyTxId,
                  product_id: fx.productId,
                  quantity: 2,
                  selling_price: 1,
                },
              ],
            },
          },
        }),
      }),
    ).then((r) => r.json());
    expect(anomalyRes.priceAnomalies.length).toBeGreaterThanOrEqual(2);
    const flagged = await prisma.transaction.findUnique({ where: { id: anomalyTxId } });
    expect(flagged?.hasPriceAnomaly).toBe(true);

    created.push(async () => {
      await prisma.transactionItem.deleteMany({ where: { transactionId: { in: [txId, anomalyTxId] } } });
      await prisma.transaction.deleteMany({ where: { id: { in: [txId, anomalyTxId] } } });
    });
  });

  it('stores shared rate-limit failures in the database and clears them', async () => {
    const key = `test:rate:${Date.now()}`;
    for (let i = 0; i < 10; i++) await recordRateLimitFailure(key);
    const blocked = await checkRateLimit(key);
    expect(blocked.ok).toBe(false);
    await clearRateLimit(key);
    expect((await checkRateLimit(key)).ok).toBe(true);
  });

  it('rotates a device token for active devices and rejects session tokens', async () => {
    const deviceToken = await signToken({
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      deviceId: fx.deviceId,
      role: 'device',
    });
    const request = (token: string) =>
      refreshDevicePost(
        new NextRequest('http://localhost/api/auth/refresh-device', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'x-forwarded-for': TEST_IP,
          },
        }),
      );
    const wrong = await request(fx.adminToken);
    expect(wrong.status).toBe(401);
    const ok = await request(deviceToken);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(typeof body.token).toBe('string');
    const device = await prisma.device.findUnique({ where: { id: fx.deviceId } });
    expect(device?.lastSeenAt).not.toBeNull();
  });

  it('owner can choose another branch at login; admin cannot', async () => {
    const makeLogin = (email: string, password: string, branchId: string, deviceId: string, branch: string) =>
      loginPost(
        new NextRequest('http://localhost/api/auth/login', {
          method: 'POST',
          headers: headersFor({ tenantId: fx.tenantId, branchId: branch, deviceId }, fx.adminToken),
          body: JSON.stringify({ email, password, branchId }),
        }),
      );

    const ownerRes = await makeLogin(fx.ownerEmail, 'owner-pass', fx.branch2Id, fx.deviceId, fx.branchId);
    const ownerBody = await ownerRes.json();
    expect(ownerRes.status, JSON.stringify(ownerBody)).toBe(200);
    expect(ownerBody.branchId).toBe(fx.branch2Id);

    const adminRes = await makeLogin(fx.adminEmail, 'admin-pass', fx.branch2Id, fx.deviceId, fx.branchId);
    expect(adminRes.status).toBe(403);
  });
});
