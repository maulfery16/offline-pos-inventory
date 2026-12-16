import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as productsGet } from '../../products/route';

const run = process.env.RUN_DB_TESTS === '1';
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

async function waitForLastSeen(deviceId: string): Promise<Date | null> {
  for (let i = 0; i < 20; i++) {
    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (device?.lastSeenAt) return device.lastSeenAt;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return null;
}

describe.skipIf(!(run && !!process.env.JWT_SECRET))('auth device lastSeenAt integration', () => {
  const suffix = Date.now().toString(36).toUpperCase();
  let tenantId = '';
  let branchId = '';
  let deviceId = '';
  let token = '';

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Last Seen Test ${suffix}`, code: `LS${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch = await prisma.branch.create({
      data: { tenantId, code: `LS${suffix.slice(-8)}`, name: 'Last Seen Branch' },
    });
    branchId = branch.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId, name: 'Last Seen Device', lastSeenAt: null },
    });
    deviceId = device.id;
    token = await signToken({
      tenantId,
      branchId,
      deviceId,
      role: 'kasir',
    });
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => {});
  });

  it('updates device lastSeenAt on an authenticated API request and throttles subsequent updates', async () => {
    const request = () =>
      productsGet(
        new NextRequest('http://localhost/api/products', {
          headers: {
            Authorization: `Bearer ${token}`,
            'x-tenant-id': tenantId,
            'x-branch-id': branchId,
            'x-device-id': deviceId,
          },
        }),
      );

    const res = await request();
    expect(res.status).toBe(200);
    const firstSeen = await waitForLastSeen(deviceId);
    expect(firstSeen).not.toBeNull();

    const res2 = await request();
    expect(res2.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const secondSeen = await prisma.device.findUnique({
      where: { id: deviceId },
      select: { lastSeenAt: true },
    });
    expect(secondSeen?.lastSeenAt?.getTime()).toBe(firstSeen?.getTime());
  });
});
