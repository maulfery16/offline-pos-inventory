/**
 * DB-backed tests for branch scoping: branches/users/devices/audit-logs,
 * shift history, strict non-owner branch login, and branch-scoped admin PIN.
 * Opt-in: `npm run test:db`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { GET as branchesGet, POST as branchesPost } from '../../branches/route';
import { PATCH as branchPatch } from '../../branches/[id]/route';
import { GET as usersGet, POST as usersPost } from '../../users/route';
import { PATCH as userPatch } from '../../users/[id]/route';
import { GET as devicesGet } from '../../devices/route';
import { DELETE as deviceDelete } from '../../devices/[id]/route';
import { GET as auditLogsGet } from '../../audit-logs/route';
import { GET as shiftHistoryGet } from '../../reports/shift/route';
import { POST as verifyAdminPinPost } from '../../auth/verify-admin-pin/route';
import { POST as loginPost } from '../../auth/login/route';
import { POST as pinVerifyPost } from '../../auth/pin-verify/route';

const run = process.env.RUN_DB_TESTS === '1' && !!process.env.JWT_SECRET;
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const TEST_IP = `198.51.101.${Math.floor(Math.random() * 200) + 1}`;

async function signToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
}

interface Ctx {
  tenantId: string;
  branch1Id: string;
  branch2Id: string;
  device1Id: string;
  device2Id: string;
  admin1Id: string;
  admin2Id: string;
  ownerId: string;
  legacyKasirId: string;
  legacyAdminId: string;
  admin1Token: string;
  ownerToken: string;
  device1Token: string;
  kasirToken: string;
}

let fx: Ctx;
const suffix = Date.now().toString(36).toUpperCase();

function headersFor(
  branchId: string,
  deviceId: string,
  token?: string,
): Record<string, string> {
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'Content-Type': 'application/json',
    'x-tenant-id': fx.tenantId,
    'x-branch-id': branchId,
    'x-device-id': deviceId,
    'x-forwarded-for': TEST_IP,
  };
}

describe.skipIf(!run)('branch scope integration', () => {
  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Branch Scope ${suffix}`, code: `BS${suffix.slice(-10)}` },
    });
    const branch1 = await prisma.branch.create({
      data: { tenantId: tenant.id, code: `B1${suffix.slice(-6)}`, name: 'Branch One' },
    });
    const branch2 = await prisma.branch.create({
      data: { tenantId: tenant.id, code: `B2${suffix.slice(-6)}`, name: 'Branch Two' },
    });
    const device1 = await prisma.device.create({
      data: { tenantId: tenant.id, branchId: branch1.id, name: 'Device One' },
    });
    const device2 = await prisma.device.create({
      data: { tenantId: tenant.id, branchId: branch2.id, name: 'Device Two' },
    });
    const pwd = await bcrypt.hash('pass123', 10);
    const pin = await bcrypt.hash('1234', 10);
    const pin2 = await bcrypt.hash('5678', 10);
    const ownerPin = await bcrypt.hash('9999', 10);
    const admin1 = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        branchId: branch1.id,
        name: 'Admin One',
        email: `admin1-${suffix}@test.local`.toLowerCase(),
        role: 'admin',
        pinHash: pin2,
        passwordHash: pwd,
      },
    });
    const admin2 = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        branchId: branch2.id,
        name: 'Admin Two',
        email: `admin2-${suffix}@test.local`.toLowerCase(),
        role: 'admin',
        pinHash: pin,
        passwordHash: pwd,
      },
    });
    const owner = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        name: 'Owner',
        email: `owner-${suffix}@test.local`.toLowerCase(),
        role: 'owner',
        pinHash: ownerPin,
        passwordHash: pwd,
      },
    });
    const kasir1 = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        branchId: branch1.id,
        name: 'Kasir One',
        role: 'kasir',
        pinHash: pin,
      },
    });
    const legacyKasir = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        name: 'Legacy Kasir',
        role: 'kasir',
        pinHash: pin,
      },
    });
    const legacyAdmin = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        name: 'Legacy Admin',
        email: `legacyadmin-${suffix}@test.local`.toLowerCase(),
        role: 'admin',
        pinHash: pin,
        passwordHash: pwd,
      },
    });

    const admin1Token = await signToken({
      tenantId: tenant.id,
      branchId: branch1.id,
      deviceId: device1.id,
      role: 'admin',
      userId: admin1.id,
      userName: admin1.name,
    });
    const ownerToken = await signToken({
      tenantId: tenant.id,
      branchId: branch1.id,
      deviceId: device1.id,
      role: 'owner',
      userId: owner.id,
      userName: owner.name,
    });
    const device1Token = await signToken({
      tenantId: tenant.id,
      branchId: branch1.id,
      deviceId: device1.id,
      role: 'device',
    });
    const kasirToken = await signToken({
      tenantId: tenant.id,
      branchId: branch1.id,
      deviceId: device1.id,
      role: 'kasir',
      userId: kasir1.id,
      userName: kasir1.name,
    });

    fx = {
      tenantId: tenant.id,
      branch1Id: branch1.id,
      branch2Id: branch2.id,
      device1Id: device1.id,
      device2Id: device2.id,
      admin1Id: admin1.id,
      admin2Id: admin2.id,
      ownerId: owner.id,
      legacyKasirId: legacyKasir.id,
      legacyAdminId: legacyAdmin.id,
      admin1Token,
      ownerToken,
      device1Token,
      kasirToken,
    };
  });

  afterAll(async () => {
    if (!fx) return;
    await prisma.auditLog.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.shiftReport.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.device.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.user.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId: fx.tenantId } });
    await prisma.tenant.delete({ where: { id: fx.tenantId } }).catch(() => {});
  });

  it('scopes branch list to admin own branch and restricts branch writes to owner', async () => {
    const adminList = await branchesGet(
      new NextRequest('http://localhost/api/branches', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
      }),
    );
    expect(adminList.status).toBe(200);
    expect((await adminList.json()).data.map((b: { id: string }) => b.id)).toEqual([
      fx.branch1Id,
    ]);

    const ownerList = await branchesGet(
      new NextRequest('http://localhost/api/branches', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    expect((await ownerList.json()).data).toHaveLength(2);

    const deviceList = await branchesGet(
      new NextRequest('http://localhost/api/branches', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.device1Token),
      }),
    );
    expect((await deviceList.json()).data).toHaveLength(2);

    const adminCreate = await branchesPost(
      new NextRequest('http://localhost/api/branches', {
        method: 'POST',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
        body: JSON.stringify({ name: 'Nope', code: `NP${suffix.slice(-4)}` }),
      }),
    );
    expect(adminCreate.status).toBe(403);

    const adminPatch = await branchPatch(
      new NextRequest(`http://localhost/api/branches/${fx.branch2Id}`, {
        method: 'PATCH',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
        body: JSON.stringify({ name: 'Changed' }),
      }),
      { params: Promise.resolve({ id: fx.branch2Id }) },
    );
    expect(adminPatch.status).toBe(403);

    const ownerPatch = await branchPatch(
      new NextRequest(`http://localhost/api/branches/${fx.branch2Id}`, {
        method: 'PATCH',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
        body: JSON.stringify({ address: 'Updated' }),
      }),
      { params: Promise.resolve({ id: fx.branch2Id }) },
    );
    expect(ownerPatch.status).toBe(200);
  });

  it('scopes user list/create/update to the actor branch unless owner', async () => {
    const adminList = await usersGet(
      new NextRequest('http://localhost/api/users', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
      }),
    );
    const adminUsers = (await adminList.json()).data as Array<{ branchId: string | null }>;
    expect(adminUsers.length).toBeGreaterThan(0);
    expect(adminUsers.every((u) => u.branchId === fx.branch1Id)).toBe(true);

    const ownerList = await usersGet(
      new NextRequest('http://localhost/api/users', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    const ownerUsers = (await ownerList.json()).data as Array<{ id: string }>;
    expect(ownerUsers.some((u) => u.id === fx.admin2Id)).toBe(true);

    const crossCreate = await usersPost(
      new NextRequest('http://localhost/api/users', {
        method: 'POST',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
        body: JSON.stringify({ name: 'Cross', pin: '2468', branchId: fx.branch2Id }),
      }),
    );
    expect(crossCreate.status).toBe(403);

    const ownCreate = await usersPost(
      new NextRequest('http://localhost/api/users', {
        method: 'POST',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
        body: JSON.stringify({ name: 'Own Cashier', pin: '2468', branchId: fx.branch1Id }),
      }),
    );
    expect(ownCreate.status).toBe(201);

    const crossUpdate = await userPatch(
      new NextRequest(`http://localhost/api/users/${fx.admin2Id}`, {
        method: 'PATCH',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
        body: JSON.stringify({ name: 'Hacked' }),
      }),
      { params: Promise.resolve({ id: fx.admin2Id }) },
    );
    expect(crossUpdate.status).toBe(403);

    const ownUpdate = await userPatch(
      new NextRequest(`http://localhost/api/users/${fx.admin2Id}`, {
        method: 'PATCH',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
        body: JSON.stringify({ name: 'Admin Two Updated' }),
      }),
      { params: Promise.resolve({ id: fx.admin2Id }) },
    );
    expect(ownUpdate.status).toBe(200);
  });

  it('allows owner to create/update admins while admins cannot manage other admins', async () => {
    const adminEmail = `newadmin-${suffix}@test.local`.toLowerCase();
    const adminHeaders = headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token);
    const ownerHeaders = headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken);

    const denied = await usersPost(
      new NextRequest('http://localhost/api/users', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          name: 'Denied Admin',
          role: 'admin',
          email: `denied-${suffix}@test.local`,
          password: 'adminpass1',
          pin: '2468',
          branchId: fx.branch1Id,
        }),
      }),
    );
    expect(denied.status).toBe(403);

    const createdRes = await usersPost(
      new NextRequest('http://localhost/api/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          name: 'New Admin',
          role: 'admin',
          email: adminEmail,
          password: 'adminpass1',
          pin: '2468',
          branchId: fx.branch1Id,
        }),
      }),
    );
    expect(createdRes.status).toBe(201);
    const created = (await createdRes.json()).data as { id: string; role: string; email: string };
    expect(created.role).toBe('admin');
    expect(created.email).toBe(adminEmail);

    const stored = await prisma.user.findUnique({
      where: { id: created.id },
      select: { passwordHash: true, pinHash: true },
    });
    expect(stored?.passwordHash).toBeTruthy();
    expect(await bcrypt.compare('adminpass1', stored!.passwordHash!)).toBe(true);

    const duplicate = await usersPost(
      new NextRequest('http://localhost/api/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          name: 'Duplicate Admin',
          role: 'admin',
          email: adminEmail,
          password: 'adminpass1',
          pin: '2468',
          branchId: fx.branch1Id,
        }),
      }),
    );
    expect(duplicate.status).toBe(409);

    const adminPatchByAdmin = await userPatch(
      new NextRequest(`http://localhost/api/users/${created.id}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ name: 'Hacked Admin' }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(adminPatchByAdmin.status).toBe(403);

    const newAdminToken = await signToken({
      tenantId: fx.tenantId,
      branchId: fx.branch1Id,
      deviceId: fx.device1Id,
      role: 'admin',
      userId: created.id,
      userName: 'New Admin',
    });
    const selfPin = await userPatch(
      new NextRequest(`http://localhost/api/users/${created.id}`, {
        method: 'PATCH',
        headers: headersFor(fx.branch1Id, fx.device1Id, newAdminToken),
        body: JSON.stringify({ pin: '1357' }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(selfPin.status).toBe(200);

    const resetPassword = await userPatch(
      new NextRequest(`http://localhost/api/users/${created.id}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ password: 'adminpass2' }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(resetPassword.status).toBe(200);
    const updated = await prisma.user.findUnique({
      where: { id: created.id },
      select: { passwordHash: true },
    });
    expect(await bcrypt.compare('adminpass2', updated!.passwordHash!)).toBe(true);

    const deactivate = await userPatch(
      new NextRequest(`http://localhost/api/users/${created.id}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(deactivate.status).toBe(200);
  });

  it('scopes device list and revocation to admin own branch', async () => {
    const adminList = await devicesGet(
      new NextRequest('http://localhost/api/devices', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
      }),
    );
    const adminDevices = (await adminList.json()).devices as Array<{ id: string }>;
    expect(adminDevices.map((d) => d.id)).toEqual([fx.device1Id]);

    const ownerList = await devicesGet(
      new NextRequest('http://localhost/api/devices', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    expect((await ownerList.json()).devices).toHaveLength(2);

    const crossDelete = await deviceDelete(
      new NextRequest(`http://localhost/api/devices/${fx.device2Id}`, {
        method: 'DELETE',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
      }),
      { params: Promise.resolve({ id: fx.device2Id }) },
    );
    expect(crossDelete.status).toBe(404);

    const ownerDelete = await deviceDelete(
      new NextRequest(`http://localhost/api/devices/${fx.device2Id}`, {
        method: 'DELETE',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
      { params: Promise.resolve({ id: fx.device2Id }) },
    );
    expect(ownerDelete.status).toBe(200);
  });

  it('scopes audit logs and shift history by branch with owner override', async () => {
    await prisma.auditLog.createMany({
      data: [
        {
          tenantId: fx.tenantId,
          branchId: fx.branch1Id,
          action: `scope.b1.${suffix}`,
        },
        {
          tenantId: fx.tenantId,
          branchId: fx.branch2Id,
          action: `scope.b2.${suffix}`,
        },
      ],
    });
    const adminAudit = await auditLogsGet(
      new NextRequest(`http://localhost/api/audit-logs?action=scope.&limit=50`, {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
      }),
    );
    expect(adminAudit.status).toBe(200);
    const adminLogs = (await adminAudit.json()).data as Array<{ branchId: string }>;
    expect(adminLogs.length).toBeGreaterThan(0);
    expect(adminLogs.every((l) => l.branchId === fx.branch1Id)).toBe(true);

    const ownerOtherAudit = await auditLogsGet(
      new NextRequest(`http://localhost/api/audit-logs?action=scope.&branchId=${fx.branch2Id}`, {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    const ownerLogs = (await ownerOtherAudit.json()).data as Array<{ branchId: string }>;
    expect(ownerLogs.length).toBeGreaterThan(0);
    expect(ownerLogs.every((l) => l.branchId === fx.branch2Id)).toBe(true);

    const ownerAllAudit = await auditLogsGet(
      new NextRequest('http://localhost/api/audit-logs?action=scope.&branchId=all', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    const allLogs = (await ownerAllAudit.json()).data as Array<{ branchId: string }>;
    expect(new Set(allLogs.map((l) => l.branchId)).size).toBe(2);

    const invalidBranch = await auditLogsGet(
      new NextRequest('http://localhost/api/audit-logs?branchId=bad', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    expect(invalidBranch.status).toBe(400);

    await prisma.shiftReport.createMany({
      data: [
        {
          tenantId: fx.tenantId,
          branchId: fx.branch1Id,
          closedByDeviceId: fx.device1Id,
          expectedCash: 100,
          physicalCash: 100,
          variance: 0,
          status: 'ok',
          totalRevenue: 100,
        },
        {
          tenantId: fx.tenantId,
          branchId: fx.branch2Id,
          closedByDeviceId: fx.device1Id,
          expectedCash: 200,
          physicalCash: 200,
          variance: 0,
          status: 'ok',
          totalRevenue: 200,
        },
      ],
    });

    const adminShifts = await shiftHistoryGet(
      new NextRequest('http://localhost/api/reports/shift?limit=20', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
      }),
    );
    const adminShiftRows = (await adminShifts.json()).data as Array<{ totalRevenue: number }>;
    expect(adminShiftRows.map((s) => s.totalRevenue)).toEqual([100]);

    const adminAll = await shiftHistoryGet(
      new NextRequest('http://localhost/api/reports/shift?limit=20&branchId=all', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
      }),
    );
    expect(adminAll.status).toBe(403);

    const ownerAll = await shiftHistoryGet(
      new NextRequest('http://localhost/api/reports/shift?limit=20&branchId=all', {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    const ownerShiftRows = (await ownerAll.json()).data as Array<{ totalRevenue: number }>;
    expect(ownerShiftRows.map((s) => s.totalRevenue).sort()).toEqual([100, 200]);

    const ownerOther = await shiftHistoryGet(
      new NextRequest(`http://localhost/api/reports/shift?limit=20&branchId=${fx.branch2Id}`, {
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.ownerToken),
      }),
    );
    expect((await ownerOther.json()).data.map((s: { totalRevenue: number }) => s.totalRevenue)).toEqual([200]);
  });

  it('rejects legacy non-owner users with null branch and scopes admin PIN to branch', async () => {
    const pinVerify = await pinVerifyPost(
      new NextRequest('http://localhost/api/auth/pin-verify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fx.device1Token}`,
          'Content-Type': 'application/json',
          'x-forwarded-for': TEST_IP,
        },
        body: JSON.stringify({ userId: fx.legacyKasirId, pin: '1234' }),
      }),
    );
    expect(pinVerify.status).toBe(403);

    const legacyLogin = await loginPost(
      new NextRequest('http://localhost/api/auth/login', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fx.device1Token}`,
          'Content-Type': 'application/json',
          'x-forwarded-for': TEST_IP,
        },
        body: JSON.stringify({
          email: `legacyadmin-${suffix}@test.local`.toLowerCase(),
          password: 'pass123',
        }),
      }),
    );
    expect(legacyLogin.status).toBe(403);

    const crossPin = await verifyAdminPinPost(
      new NextRequest('http://localhost/api/auth/verify-admin-pin', {
        method: 'POST',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
        body: JSON.stringify({ pin: '1234' }),
      }),
    );
    expect(crossPin.status).toBe(401);

    const ownPin = await verifyAdminPinPost(
      new NextRequest('http://localhost/api/auth/verify-admin-pin', {
        method: 'POST',
        headers: headersFor(fx.branch1Id, fx.device1Id, fx.admin1Token),
        body: JSON.stringify({ pin: '5678' }),
      }),
    );
    expect(ownPin.status).toBe(200);
  });
});
