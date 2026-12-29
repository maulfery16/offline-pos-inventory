/**
 * DB-backed tests for GET /api/transactions pagination and search.
 * Opt-in: `npm run test:db`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as transactionsGet } from '../route';

const run = process.env.RUN_DB_TESTS === '1' && !!process.env.JWT_SECRET;
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

const suffix = Date.now().toString(36).toUpperCase();
let ctx: { tenantId: string; branchId: string; deviceId: string; token: string };

function listRequest(query: string) {
  return transactionsGet(
    new NextRequest(`http://localhost/api/transactions?${query}`, {
      headers: {
        Authorization: `Bearer ${ctx.token}`,
        'x-tenant-id': ctx.tenantId,
        'x-branch-id': ctx.branchId,
        'x-device-id': ctx.deviceId,
      },
    }),
  );
}

describe.skipIf(!run)('GET /api/transactions pagination', () => {
  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Pagination ${suffix}`, code: `PG${suffix.slice(-10)}` },
    });
    const branch = await prisma.branch.create({
      data: { tenantId: tenant.id, code: `PB${suffix.slice(-6)}`, name: 'Pagination Branch' },
    });
    const device = await prisma.device.create({
      data: { tenantId: tenant.id, branchId: branch.id, name: 'Pagination Device' },
    });
    const owner = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        branchId: branch.id,
        name: 'Owner Pagination',
        role: 'owner',
        pinHash: await bcrypt.hash('1234', 10),
      },
    });
    const group = await prisma.customerGroup.create({
      data: {
        tenantId: tenant.id,
        code: `PG${suffix.slice(-6)}`,
        name: 'Pagination Group',
        discount: 0,
        priceLevel: 1,
      },
    });
    const customer = await prisma.customer.create({
      data: {
        tenantId: tenant.id,
        code: `PC${suffix.slice(-6)}`,
        name: 'Siti Pelanggan',
        phone: '081234567890',
        customerGroupId: group.id,
      },
    });
    const token = await signToken({
      tenantId: tenant.id,
      branchId: branch.id,
      deviceId: device.id,
      role: 'owner',
      userId: owner.id,
      userName: owner.name,
    });
    ctx = { tenantId: tenant.id, branchId: branch.id, deviceId: device.id, token };

    await prisma.transaction.createMany({
      data: [
        {
          id: randomUUID(),
          tenantId: tenant.id,
          branchId: branch.id,
          deviceId: device.id,
          receiptNumber: `RCP-1-${suffix}`,
          totalAmount: 1000,
          paymentMethod: 'tunai',
          cashierId: owner.id,
          customerId: customer.id,
          transactionDate: new Date('2026-12-01T10:00:00.000Z'),
        },
        {
          id: randomUUID(),
          tenantId: tenant.id,
          branchId: branch.id,
          deviceId: device.id,
          receiptNumber: `RCP-2-${suffix}`,
          totalAmount: 2000,
          paymentMethod: 'tunai',
          cashierId: owner.id,
          transactionDate: new Date('2026-12-02T10:00:00.000Z'),
        },
        {
          id: randomUUID(),
          tenantId: tenant.id,
          branchId: branch.id,
          deviceId: device.id,
          receiptNumber: `RCP-3-${suffix}`,
          totalAmount: 3000,
          paymentMethod: 'qris',
          cashierId: owner.id,
          transactionDate: new Date('2026-12-03T10:00:00.000Z'),
        },
      ],
    });
  });

  afterAll(async () => {
    if (!ctx) return;
    await prisma.transaction.deleteMany({ where: { tenantId: ctx.tenantId } });
    await prisma.customer.deleteMany({ where: { tenantId: ctx.tenantId } });
    await prisma.customerGroup.deleteMany({ where: { tenantId: ctx.tenantId } });
    await prisma.user.deleteMany({ where: { tenantId: ctx.tenantId } });
    await prisma.device.deleteMany({ where: { tenantId: ctx.tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId: ctx.tenantId } });
    await prisma.tenant.delete({ where: { id: ctx.tenantId } }).catch(() => {});
  });

  it('returns page slice and pagination metadata ordered newest first', async () => {
    const firstRes = await listRequest('page=1&limit=2');
    expect(firstRes.status).toBe(200);
    const first = await firstRes.json();
    expect(first.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(first.data.map((r: { receiptNumber: string }) => r.receiptNumber)).toEqual([
      `RCP-3-${suffix}`,
      `RCP-2-${suffix}`,
    ]);

    const secondRes = await listRequest('page=2&limit=2');
    const second = await secondRes.json();
    expect(second.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(second.data.map((r: { receiptNumber: string }) => r.receiptNumber)).toEqual([
      `RCP-1-${suffix}`,
    ]);
  });

  it('searches receipt number and customer name before paginating', async () => {
    const byReceiptRes = await listRequest('search=RCP-2&page=1&limit=10');
    const byReceipt = await byReceiptRes.json();
    expect(byReceipt.pagination.total).toBe(1);
    expect(byReceipt.data[0].receiptNumber).toBe(`RCP-2-${suffix}`);

    const byCustomerRes = await listRequest('search=Siti&page=1&limit=10');
    const byCustomer = await byCustomerRes.json();
    expect(byCustomer.pagination.total).toBe(1);
    expect(byCustomer.data[0].receiptNumber).toBe(`RCP-1-${suffix}`);
    expect(byCustomer.data[0].customerName).toBe('Siti Pelanggan');

    const byCashierRes = await listRequest('search=Owner%20Pagination&page=1&limit=10');
    const byCashier = await byCashierRes.json();
    expect(byCashier.pagination.total).toBe(3);
  });
});
