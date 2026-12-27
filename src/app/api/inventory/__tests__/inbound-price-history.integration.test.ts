/**
 * DB-backed tests for inbound price-history recording: duplicate product lines
 * coalesce into one history row, and autoUpdatePrice=false records nothing.
 * Opt-in: `npm run test:db`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { POST as inboundPost } from '../../inbound/route';

const run = process.env.RUN_DB_TESTS === '1' && !!process.env.JWT_SECRET;
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const suffix = Date.now().toString(36).toUpperCase();

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

describe.skipIf(!run)('inbound price history integration', () => {
  let tenantId = '';
  let branchId = '';
  let deviceId = '';
  let unitId = '';
  let supplierId = '';
  let productAutoId = '';
  let productManualId = '';
  let token = '';

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Inbound Price ${suffix}`, code: `IP${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch = await prisma.branch.create({
      data: { tenantId, code: `I1${suffix.slice(-8)}`, name: 'Inbound Branch' },
    });
    branchId = branch.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId, name: 'Inbound Device' },
    });
    deviceId = device.id;
    const admin = await prisma.user.create({
      data: {
        tenantId,
        branchId,
        name: 'Inbound Admin',
        email: `inbound-admin-${suffix}@test.local`.toLowerCase(),
        role: 'admin',
        pinHash: 'x',
      },
    });
    token = await signToken({
      tenantId,
      branchId,
      deviceId,
      role: 'admin',
      userId: admin.id,
      userName: admin.name,
    });

    const unit = await prisma.unit.create({
      data: { tenantId, code: `U${suffix.slice(-7)}`, name: 'Pcs' },
    });
    unitId = unit.id;
    const supplier = await prisma.supplier.create({
      data: { tenantId, code: `S${suffix.slice(-7)}`, name: 'Inbound Supplier' },
    });
    supplierId = supplier.id;

    const makeProduct = async (name: string, autoUpdatePrice: boolean, basePrice: number) => {
      const product = await prisma.product.create({
        data: {
          tenantId,
          sku: `INB-${name}-${suffix}`,
          name,
          itemType: 'INV',
          defaultPrice: basePrice,
          basePrice,
          baseCost: 500,
          baseUnitId: unitId,
          unitId,
        },
      });
      await prisma.productBranch.create({
        data: {
          tenantId,
          branchId,
          productId: product.id,
          baseCost: 500,
          basePrice,
          priceScheme: 'SINGLE',
          margin: 20,
          autoUpdatePrice,
        },
      });
      return product.id;
    };
    productAutoId = await makeProduct('Auto', true, 1000);
    productManualId = await makeProduct('Manual', false, 500);
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.priceHistory.deleteMany({ where: { tenantId } });
    await prisma.stockMovement.deleteMany({ where: { tenantId } });
    await prisma.inventoryBatch.deleteMany({ where: { tenantId } });
    await prisma.goodsReceipt.deleteMany({ where: { tenantId } });
    await prisma.productBranch.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.supplier.deleteMany({ where: { tenantId } });
    await prisma.unit.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  const postInbound = (invoiceNumber: string, items: Array<Record<string, unknown>>) =>
    inboundPost(
      new NextRequest('http://localhost/api/inbound', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'x-tenant-id': tenantId,
          'x-branch-id': branchId,
          'x-device-id': deviceId,
        },
        body: JSON.stringify({
          requestId: randomUUID(),
          supplierId,
          invoiceNumber,
          items,
        }),
      }),
    );

  it('coalesces duplicate product lines into one history row (old → final price)', async () => {
    const invoice = `INV-DUP-${suffix}`;
    const res = await postInbound(invoice, [
      { productId: productAutoId, unitId, qty: 1, unitCost: 1000 },
      { productId: productAutoId, unitId, qty: 1, unitCost: 2000 },
    ]);
    expect(res.status).toBe(201);

    const rows = await prisma.priceHistory.findMany({
      where: { tenantId, productId: productAutoId },
    });
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].oldPrice)).toBe(1000);
    expect(Number(rows[0].newPrice)).toBe(2400);
    expect(rows[0].source).toBe('inbound');
    expect(rows[0].referenceLabel).toBe(invoice);
  });

  it('writes no history when autoUpdatePrice is false and keeps branch price', async () => {
    const invoice = `INV-MAN-${suffix}`;
    const res = await postInbound(invoice, [
      { productId: productManualId, unitId, qty: 1, unitCost: 1000 },
    ]);
    expect(res.status).toBe(201);

    const rows = await prisma.priceHistory.findMany({
      where: { tenantId, productId: productManualId },
    });
    expect(rows).toHaveLength(0);
    const branch = await prisma.productBranch.findUnique({
      where: { tenantId_branchId_productId: { tenantId, branchId, productId: productManualId } },
    });
    expect(Number(branch?.basePrice)).toBe(500);
  });
});
