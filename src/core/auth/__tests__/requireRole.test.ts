import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({ deviceActive: true, userActive: true }));

vi.mock('@/core/db/prisma', () => ({
  prisma: {
    device: {
      findFirst: vi.fn(async () =>
        state.deviceActive ? { id: 'device-1' } : null,
      ),
    },
    user: {
      findFirst: vi.fn(async () =>
        state.userActive ? { id: 'user-1' } : null,
      ),
    },
  },
}));

vi.mock('.././index', () => ({
  verifyJWT: vi.fn(async (token: string) => ({
    tenantId: 'tenant-1',
    branchId: 'branch-1',
    deviceId: 'device-1',
    role: token === 'owner-token' ? 'owner' : token === 'device-token' ? 'device' : 'kasir',
    ...(token === 'user-token' ? { userId: 'user-1' } : {}),
  })),
}));

import { requireRole } from '.././requireRole';

function request(token: string, overrides: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/test', {
    headers: {
      authorization: `Bearer ${token}`,
      'x-tenant-id': 'tenant-1',
      'x-branch-id': 'branch-1',
      'x-device-id': 'device-1',
      ...overrides,
    },
  });
}

describe('requireRole', () => {
  beforeEach(() => {
    state.deviceActive = true;
    state.userActive = true;
  });

  it('lets an owner through an admin-only check', async () => {
    expect(await requireRole(request('owner-token'), ['admin'])).toBeNull();
  });

  it('rejects a cashier on an admin-only check', async () => {
    const res = await requireRole(request('kasir-token'), ['admin']);
    expect(res?.status).toBe(403);
  });

  it('rejects a device token on an admin-only check', async () => {
    const res = await requireRole(request('device-token'), ['admin']);
    expect(res?.status).toBe(403);
  });

  it('rejects a header tenant that does not match the token', async () => {
    const res = await requireRole(
      request('owner-token', { 'x-tenant-id': 'tenant-2' }),
      ['admin'],
    );
    expect(res?.status).toBe(401);
  });

  it('rejects a revoked device', async () => {
    state.deviceActive = false;
    const res = await requireRole(request('owner-token'), ['admin']);
    expect(res?.status).toBe(401);
  });

  it('rejects a session whose user has been deactivated', async () => {
    state.userActive = false;
    const res = await requireRole(request('user-token'), ['kasir']);
    expect(res?.status).toBe(401);
  });
});
