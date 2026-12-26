/**
 * DB-backed tests for production hardening:
 * REST checkout attributes/discounts/void, shift open/close parity,
 * admin PIN verification, profit range/branch scope, user PIN reset, and
 * owner branch login.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { getOrCreateTestDevice } from './deviceFixture';
import { POST as transactionsPost } from '../../transactions/route';
import { GET as recentGet } from '../../transactions/recent/route';
import { POST as shiftClosePost } from '../../reports/shift/close/route';
import { GET as shiftOpenGet } from '../../reports/shift/open/route';
import { GET as profitGet } from '../../reports/profit/route';
import { POST as verifyAdminPinPost } from '../../auth/verify-admin-pin/route';
import { POST as loginPost } from '../../auth/login/route';
import { POST as usersPost } from '../../users/route';
import { PATCH as userPatch } from '../../users/[id]/route';
import { POST as refreshDevicePost } from '../../auth/refresh-device/route';
import { POST as refreshSessionPost } from '../../auth/refresh-session/route';
import { POST as transactionVoidPost } from '../../transactions/[id]/void/route';
import { POST as shiftCashPost } from '../../reports/shift/cash/route';
import { PATCH as shiftResolvePatch } from '../../reports/shift/[id]/resolve/route';
import { POST as switchBranchPost } from '../../auth/switch-branch/route';
import { POST as changePasswordPost } from '../../auth/change-password/route';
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
    const device = await getOrCreateTestDevice();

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
        pinHash: await bcrypt.hash('654321', 10),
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
    const ok = await request('654321');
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

  it('restricts profit report to owner and filters by WIB day', async () => {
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
    await prisma.transactionItem.create({
      data: {
        transactionId: txId,
        productId: fx.productId,
        quantity: 1,
        sellingPrice: 12345,
        discountAmount: 0,
      },
    });
    created.push(() => prisma.transaction.deleteMany({ where: { id: tx.id } }));

    const adminProfit = await profitGet(
      new NextRequest('http://localhost/api/reports/profit?from=2026-12-15&to=2026-12-15', {
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken),
      }),
    );
    expect(adminProfit.status).toBe(403);

    const own = await profitGet(
      new NextRequest('http://localhost/api/reports/profit?from=2026-12-15&to=2026-12-15', {
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.ownerToken),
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

  it('applies customer discount and stores attribution through REST checkout', async () => {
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
    const txId = randomUUID();
    const headers = headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken);
    const res = await transactionsPost(
      new NextRequest('http://localhost/api/transactions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: txId,
          customerId: customer.id,
          paymentMethod: 'tunai',
          cashReceived: 2000,
          expectedTotal: 1800,
          items: [{ productId: fx.productId, unitId: null, quantity: 2, sellingPrice: 1000 }],
        }),
      }),
    );
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    const saved = await prisma.transaction.findUnique({
      where: { id: txId },
      include: { items: true },
    });
    expect(Number(saved?.totalAmount)).toBe(1800);
    expect(Number(saved?.discountAmount)).toBe(200);
    expect(saved?.customerId).toBe(customer.id);
    expect(saved?.cashierId).toBe(fx.adminId);
    expect(Number(saved?.cashReceived)).toBe(2000);
    expect(Number(saved?.items[0].discountAmount)).toBe(200);

    const recent = await recentGet(new NextRequest('http://localhost/api/transactions/recent', { headers }));
    const recentJson = await recent.json();
    expect(recentJson.data.some((row: { id: string }) => row.id === txId)).toBe(true);

    const staleId = randomUUID();
    const staleRes = await transactionsPost(
      new NextRequest('http://localhost/api/transactions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: staleId,
          customerId: customer.id,
          paymentMethod: 'tunai',
          cashReceived: 1000,
          expectedTotal: 899,
          items: [{ productId: fx.productId, unitId: null, quantity: 1, sellingPrice: 1000 }],
        }),
      }),
    );
    expect(staleRes.status).toBe(409);
    expect((await staleRes.json()).code).toBe('TOTAL_MISMATCH');
    expect(await prisma.transaction.findUnique({ where: { id: staleId } })).toBeNull();

    const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const profitRes = await profitGet(
      new NextRequest(`http://localhost/api/reports/profit?from=${todayWib}&to=${todayWib}`, {
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.ownerToken),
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

    created.push(async () => {
      const items = await prisma.transactionItem.findMany({ where: { transactionId: txId }, select: { id: true } });
      const itemIds = items.map((i) => i.id);
      if (itemIds.length) await prisma.transactionItemBatch.deleteMany({ where: { transactionItemId: { in: itemIds } } });
      await prisma.transactionItem.deleteMany({ where: { transactionId: txId } });
      await prisma.transaction.deleteMany({ where: { id: txId } });
      await prisma.customer.delete({ where: { id: customer.id } });
      await prisma.customerGroup.delete({ where: { id: group.id } });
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

  it('requires admin approval token for manual discount and stores rounding/reference', async () => {
    const stamp = Date.now().toString(36).toUpperCase();
    const product = await prisma.product.create({
      data: {
        tenantId: fx.tenantId,
        sku: `MDS-${stamp}`,
        name: `Manual Discount Service ${stamp}`,
        itemType: 'SRV',
        defaultPrice: 1025,
        basePrice: 1025,
        baseCost: 0,
        priceScheme: 'SINGLE',
      },
    });
    const cleanupTx: string[] = [];
    created.push(async () => {
      if (cleanupTx.length) {
        const items = await prisma.transactionItem.findMany({ where: { transactionId: { in: cleanupTx } }, select: { id: true } });
        const itemIds = items.map((i) => i.id);
        if (itemIds.length) await prisma.transactionItemBatch.deleteMany({ where: { transactionItemId: { in: itemIds } } });
        await prisma.transactionItem.deleteMany({ where: { transactionId: { in: cleanupTx } } });
        await prisma.transaction.deleteMany({ where: { id: { in: cleanupTx } } });
      }
      await prisma.product.delete({ where: { id: product.id } });
    });

    const headers = headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken);
    const makeSale = (txId: string, approval?: string) =>
      transactionsPost(
        new NextRequest('http://localhost/api/transactions', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            id: txId,
            paymentMethod: 'qris',
            paymentReference: 'QRIS-123',
            manualDiscountAmount: 300,
            roundingAmount: 50,
            discountApproval: approval,
            expectedTotal: 1800,
            items: [{ productId: product.id, unitId: null, quantity: 2, sellingPrice: 1025 }],
          }),
        }),
      );

    const deniedTx = randomUUID();
    cleanupTx.push(deniedTx);
    const deniedRes = await makeSale(deniedTx);
    expect(deniedRes.status).toBe(400);
    expect((await deniedRes.json()).code).toBe('DISCOUNT_APPROVAL_REQUIRED');
    expect(await prisma.transaction.findUnique({ where: { id: deniedTx } })).toBeNull();

    const pinRes = await verifyAdminPinPost(
      new NextRequest('http://localhost/api/auth/verify-admin-pin', {
        method: 'POST',
        headers,
        body: JSON.stringify({ pin: '654321' }),
      }),
    );
    const pinJson = await pinRes.json();
    expect(pinJson.approvalToken).toBeTruthy();

    const okTx = randomUUID();
    cleanupTx.push(okTx);
    const okRes = await makeSale(okTx, pinJson.approvalToken);
    expect(okRes.status).toBe(201);
    const saved = await prisma.transaction.findUnique({ where: { id: okTx } });
    expect(Number(saved?.totalAmount)).toBe(1800);
    expect(Number(saved?.manualDiscountAmount)).toBe(300);
    expect(Number(saved?.roundingAmount)).toBe(50);
    expect(saved?.discountApprovedBy).toBe(fx.adminId);
    expect(saved?.paymentReference).toBe('QRIS-123');

    const recent = await recentGet(new NextRequest('http://localhost/api/transactions/recent', { headers }));
    const recentJson = await recent.json();
    const row = recentJson.data.find((item: { id: string }) => item.id === okTx);
    expect(row?.paymentReference).toBe('QRIS-123');
    expect(row?.cashReceived).toBe(1800);
  });

  it('voids a posted sale, restores batch stock, and excludes it from profit', async () => {
    const stamp = Date.now().toString(36).toUpperCase();
    const product = await prisma.product.create({
      data: {
        tenantId: fx.tenantId,
        sku: `VDS-${stamp}`,
        name: `Void Product ${stamp}`,
        itemType: 'INV',
        defaultPrice: 1000,
        basePrice: 1000,
        baseCost: 500,
        priceScheme: 'SINGLE',
      },
    });
    const batch = await prisma.inventoryBatch.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        productId: product.id,
        batchNumber: `VDB-${stamp}`,
        receivedDate: new Date(),
        unitCost: 500,
        initialQty: 10,
        currentQty: 10,
      },
    });
    const txId = randomUUID();
    const headers = headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.adminToken);
    const saleRes = await transactionsPost(
      new NextRequest('http://localhost/api/transactions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: txId,
          paymentMethod: 'tunai',
          cashReceived: 2000,
          expectedTotal: 2000,
          items: [{ productId: product.id, unitId: null, quantity: 2, sellingPrice: 1000 }],
        }),
      }),
    );
    expect(saleRes.status).toBe(201);
    expect((await prisma.inventoryBatch.findUnique({ where: { id: batch.id } }))?.currentQty).toBe(8);

    const ownerHeaders = headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.ownerToken);
    const adminVoid = await transactionVoidPost(
      new NextRequest(`http://localhost/api/transactions/${txId}/void`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: 'admin tidak boleh void' }),
      }),
      { params: Promise.resolve({ id: txId }) },
    );
    expect(adminVoid.status).toBe(403);

    const voidRes = await transactionVoidPost(
      new NextRequest(`http://localhost/api/transactions/${txId}/void`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ reason: 'salah input' }),
      }),
      { params: Promise.resolve({ id: txId }) },
    );
    expect(voidRes.status).toBe(200);
    const restored = await prisma.inventoryBatch.findUnique({ where: { id: batch.id } });
    expect(restored?.currentQty).toBe(10);
    const tx = await prisma.transaction.findUnique({ where: { id: txId } });
    expect(tx?.status).toBe('void');
    expect(tx?.voidReason).toBe('salah input');
    const movement = await prisma.stockMovement.findFirst({ where: { referenceId: txId, type: 'sale_void' } });
    expect(movement?.qtyDelta).toBe(2);

    const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const profitRes = await profitGet(
      new NextRequest(`http://localhost/api/reports/profit?from=${todayWib}&to=${todayWib}`, { headers: ownerHeaders }),
    );
    const profitJson = await profitRes.json();
    expect(profitJson.items.some((item: { productId: string }) => item.productId === product.id)).toBe(false);

    const replay = await transactionVoidPost(
      new NextRequest(`http://localhost/api/transactions/${txId}/void`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ reason: 'lagi' }),
      }),
      { params: Promise.resolve({ id: txId }) },
    );
    expect((await replay.json()).replayed).toBe(true);

    created.push(async () => {
      const items = await prisma.transactionItem.findMany({ where: { transactionId: txId }, select: { id: true } });
      const itemIds = items.map((i) => i.id);
      if (itemIds.length) await prisma.transactionItemBatch.deleteMany({ where: { transactionItemId: { in: itemIds } } });
      await prisma.transactionItem.deleteMany({ where: { transactionId: txId } });
      await prisma.transaction.deleteMany({ where: { id: txId } });
      await prisma.stockMovement.deleteMany({ where: { productId: product.id } });
      await prisma.inventoryBatch.delete({ where: { id: batch.id } });
      await prisma.product.delete({ where: { id: product.id } });
    });
  });

  it('refreshes an active session cookie and accepts only a short expiry grace', async () => {
    const refresh = (token: string) =>
      refreshSessionPost(
        new NextRequest('http://localhost/api/auth/refresh-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }),
      );
    const activeRes = await refresh(fx.adminToken);
    const activeJson = await activeRes.json();
    expect(activeRes.status).toBe(200);
    expect(activeJson.expiresAt).toBeGreaterThan(Date.now() + 7 * 60 * 60 * 1000);
    expect(activeRes.headers.get('set-cookie') ?? '').toContain('pos_session=');

    const makeExpiredToken = (secondsAgo: number) =>
      new SignJWT({
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        deviceId: fx.deviceId,
        role: 'admin',
        userId: fx.adminId,
        userName: 'Admin',
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime(Math.floor(Date.now() / 1000) - secondsAgo)
        .sign(secret);

    expect((await refresh(await makeExpiredToken(60))).status).toBe(200);
    expect((await refresh(await makeExpiredToken(400))).status).toBe(401);

    const cappedToken = await new SignJWT({
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      deviceId: fx.deviceId,
      role: 'admin',
      userId: fx.adminId,
      userName: 'Admin',
      sessionStartedAt: Date.now() - 25 * 60 * 60 * 1000,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(secret);
    expect((await refresh(cappedToken)).status).toBe(401);
  });

  it('tracks cash drawer opening/in/out and resolves shift variance', async () => {
    const device = await prisma.device.create({
      data: { tenantId: fx.tenantId, branchId: fx.branchId, name: `Cash Device ${Date.now()}` },
    });
    const token = await signToken({
      tenantId: fx.tenantId,
      branchId: fx.branchId,
      deviceId: device.id,
      role: 'kasir',
      userId: fx.adminId,
      userName: 'Kasir Kas',
    });
    const headers = headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: device.id }, token);
    const postCash = (type: string, amount: number) =>
      shiftCashPost(
        new NextRequest('http://localhost/api/reports/shift/cash', {
          method: 'POST',
          headers,
          body: JSON.stringify({ type, amount }),
        }),
      );
    expect((await postCash('opening', 50000)).status).toBe(201);
    expect((await postCash('in', 10000)).status).toBe(201);
    expect((await postCash('out', 5000)).status).toBe(201);
    expect((await postCash('opening', 20000)).status).toBe(409);

    const tx = await prisma.transaction.create({
      data: {
        id: randomUUID(),
        tenantId: fx.tenantId,
        branchId: fx.branchId,
        deviceId: device.id,
        receiptNumber: `RCP-CASH-${Date.now()}`,
        totalAmount: 4000,
        paymentMethod: 'tunai',
      },
    });
    const openRes = await shiftOpenGet(new NextRequest('http://localhost/api/reports/shift/open', { headers }));
    const openJson = await openRes.json();
    expect(openJson.openingCash).toBe(50000);
    expect(openJson.cashIn).toBe(10000);
    expect(openJson.cashOut).toBe(5000);
    expect(openJson.expectedCash).toBe(59000);

    const closeRes = await shiftClosePost(
      new NextRequest('http://localhost/api/reports/shift/close', {
        method: 'POST',
        headers,
        body: JSON.stringify({ cashAmount: 59000 }),
      }),
    );
    const closeJson = await closeRes.json();
    expect(closeJson.status).toBe('ok');
    expect(closeJson.expectedCash).toBe(59000);
    expect(closeJson.variance).toBe(0);

    const resolveRes = await shiftResolvePatch(
      new NextRequest(`http://localhost/api/reports/shift/${closeJson.shiftReportId}/resolve`, {
        method: 'PATCH',
        headers: headersFor({ tenantId: fx.tenantId, branchId: fx.branchId, deviceId: fx.deviceId }, fx.ownerToken),
        body: JSON.stringify({ note: 'sudah dicek' }),
      }),
      { params: Promise.resolve({ id: closeJson.shiftReportId }) },
    );
    expect(resolveRes.status).toBe(200);
    const resolved = await resolveRes.json();
    expect(resolved.resolutionNote).toBe('sudah dicek');

    created.push(async () => {
      await prisma.cashDrawerEntry.deleteMany({ where: { deviceId: device.id } });
      await prisma.shiftReport.deleteMany({ where: { closedByDeviceId: device.id } });
      await prisma.transaction.deleteMany({ where: { id: tx.id } });
      await prisma.device.delete({ where: { id: device.id } });
    });
  });

  it('owner switches active branch and changes own password', async () => {
    const switchRes = await switchBranchPost(
      new NextRequest('http://localhost/api/auth/switch-branch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fx.ownerToken}`,
          'Content-Type': 'application/json',
          'x-forwarded-for': TEST_IP,
        },
        body: JSON.stringify({ branchId: fx.branch2Id }),
      }),
    );
    const switchJson = await switchRes.json();
    expect(switchRes.status, JSON.stringify(switchJson)).toBe(200);
    expect(switchJson.branchId).toBe(fx.branch2Id);
    expect(switchRes.headers.get('set-cookie')).toContain('pos_session=');

    const change = (currentPassword: string, newPassword: string) =>
      changePasswordPost(
        new NextRequest('http://localhost/api/auth/change-password', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${fx.ownerToken}`,
            'Content-Type': 'application/json',
            'x-forwarded-for': TEST_IP,
          },
          body: JSON.stringify({ currentPassword, newPassword }),
        }),
      );
    expect((await change('owner-pass', 'owner-pass-baru')).status).toBe(200);
    const newLogin = await loginPost(
      new NextRequest('http://localhost/api/auth/login', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fx.adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: fx.ownerEmail, password: 'owner-pass-baru' }),
      }),
    );
    expect(newLogin.status).toBe(200);
    expect((await change('owner-pass-baru', 'owner-pass')).status).toBe(200);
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
