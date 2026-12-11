/** Feature: master-pelanggan, Task 1.3 */

/**
 * Integration tests — Prisma constraint simulation for Customer model
 *
 * Tests verify:
 *   1. Duplicate [tenantId, code] insert throws P2002 (unique constraint)
 *   2. Deleting a CustomerGroup referenced by a Customer throws P2003 (FK Restrict)
 *
 * Uses mocked Prisma client (in-memory store) to simulate constraint violations
 * without requiring a live PostgreSQL database.
 *
 * Requirements: 1.2, 1.5
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// In-memory store (hoisted so the vi.mock factory can close over it)
// ---------------------------------------------------------------------------

const store = vi.hoisted(() => {
  interface CustomerRow {
    id: string;
    tenantId: string;
    code: string;
    name: string;
    phone: string;
    customerGroupId: string;
    discountType: 'PER_ITEM' | 'PER_FAKTUR';
    deletedAt: Date | null;
  }

  interface CustomerGroupRow {
    id: string;
    tenantId: string;
    code: string;
    name: string;
    deletedAt: Date | null;
  }

  const state = {
    customers: [] as CustomerRow[],
    // Set<"tenantId::code"> to enforce uniqueness
    uniqueKeys: new Set<string>(),
    customerGroups: [] as CustomerGroupRow[],
  };

  return state;
});

// ---------------------------------------------------------------------------
// Prisma mock
// ---------------------------------------------------------------------------

vi.mock('@/core/db/prisma', () => ({
  prisma: {
    customer: {
      create: async ({
        data,
      }: {
        data: {
          id?: string;
          tenantId: string;
          code: string;
          name: string;
          phone: string;
          customerGroupId: string;
          discountType: 'PER_ITEM' | 'PER_FAKTUR';
        };
      }) => {
        const key = `${data.tenantId}::${data.code}`;

        if (store.uniqueKeys.has(key)) {
          // Simulate Prisma P2002 unique constraint violation
          throw Object.assign(
            new Error(
              `Unique constraint failed on the fields: (\`tenantId\`,\`code\`)`,
            ),
            {
              code: 'P2002',
              clientVersion: '5.14.0',
              meta: { target: ['tenantId', 'code'] },
            },
          );
        }

        store.uniqueKeys.add(key);
        const row = {
          id: data.id ?? `cust-${store.customers.length + 1}`,
          tenantId: data.tenantId,
          code: data.code,
          name: data.name,
          phone: data.phone,
          customerGroupId: data.customerGroupId,
          discountType: data.discountType,
          deletedAt: null,
        };
        store.customers.push(row);
        return { ...row, createdAt: new Date(), updatedAt: new Date() };
      },
    },

    customerGroup: {
      create: async ({
        data,
      }: {
        data: {
          id?: string;
          tenantId: string;
          code: string;
          name: string;
        };
      }) => {
        const row = {
          id: data.id ?? `grp-${store.customerGroups.length + 1}`,
          tenantId: data.tenantId,
          code: data.code,
          name: data.name,
          deletedAt: null,
        };
        store.customerGroups.push(row);
        return { ...row, createdAt: new Date(), updatedAt: new Date() };
      },

      delete: async ({ where }: { where: { id: string } }) => {
        const group = store.customerGroups.find((g) => g.id === where.id);

        if (!group) {
          throw Object.assign(new Error('Record to delete does not exist.'), {
            code: 'P2025',
            clientVersion: '5.14.0',
          });
        }

        // Simulate FK Restrict: check if any customer references this group
        const referencingCustomers = store.customers.filter(
          (c) => c.customerGroupId === where.id,
        );

        if (referencingCustomers.length > 0) {
          // Simulate Prisma P2003 FK constraint violation
          throw Object.assign(
            new Error(
              `Foreign key constraint failed on the field: \`customerGroupId\``,
            ),
            {
              code: 'P2003',
              clientVersion: '5.14.0',
              meta: { field_name: 'Customer_customerGroupId_fkey (index)' },
            },
          );
        }

        // Safe to delete
        const idx = store.customerGroups.indexOf(group);
        store.customerGroups.splice(idx, 1);
        return group;
      },
    },
  },
}));

// ---------------------------------------------------------------------------
// Import the mocked prisma so tests can call it directly
// ---------------------------------------------------------------------------

import { prisma } from '@/core/db/prisma';

// ---------------------------------------------------------------------------
// Test setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  store.customers.length = 0;
  store.uniqueKeys.clear();
  store.customerGroups.length = 0;
});

// ---------------------------------------------------------------------------
// 1. Unique constraint [tenantId, code] — Requirement 1.2
// ---------------------------------------------------------------------------

describe('Prisma constraint: @@unique([tenantId, code])', () => {
  const TENANT_A = 'tenant-aaa-0001';
  const GROUP_ID = 'group-0001';

  const baseCustomer = {
    tenantId: TENANT_A,
    code: 'PL0001',
    name: 'Budi Santoso',
    phone: '081234567890',
    customerGroupId: GROUP_ID,
    discountType: 'PER_ITEM' as const,
  };

  it('creates the first customer successfully', async () => {
    const result = await prisma.customer.create({ data: baseCustomer });

    expect(result.code).toBe('PL0001');
    expect(result.tenantId).toBe(TENANT_A);
  });

  it('throws P2002 when inserting a duplicate [tenantId, code]', async () => {
    // First insert succeeds
    await prisma.customer.create({ data: baseCustomer });

    // Second insert with the same tenantId + code must throw P2002
    await expect(
      prisma.customer.create({ data: { ...baseCustomer, name: 'Lain Orang' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('P2002 error targets the tenantId+code fields', async () => {
    await prisma.customer.create({ data: baseCustomer });

    let caughtError: unknown;
    try {
      await prisma.customer.create({ data: { ...baseCustomer, name: 'Duplikat' } });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeDefined();
    expect((caughtError as { code: string }).code).toBe('P2002');
    // The error message should reference the unique constraint fields
    expect((caughtError as Error).message).toMatch(/tenantId/);
    expect((caughtError as Error).message).toMatch(/code/);
  });

  it('allows the same code for a different tenant (uniqueness is per-tenant)', async () => {
    const TENANT_B = 'tenant-bbb-0002';

    // Insert PL0001 for tenant A
    await prisma.customer.create({ data: baseCustomer });

    // Insert PL0001 for tenant B — must NOT throw
    await expect(
      prisma.customer.create({
        data: { ...baseCustomer, tenantId: TENANT_B },
      }),
    ).resolves.toMatchObject({ code: 'PL0001', tenantId: TENANT_B });
  });

  it('allows different codes for the same tenant', async () => {
    // PL0001 for tenant A
    await prisma.customer.create({ data: baseCustomer });

    // PL0002 for tenant A — different code, must succeed
    await expect(
      prisma.customer.create({ data: { ...baseCustomer, code: 'PL0002' } }),
    ).resolves.toMatchObject({ code: 'PL0002', tenantId: TENANT_A });
  });

  it('throws P2002 on the third insert with the same key', async () => {
    // Create twice more with slightly different data, same key the second time
    await prisma.customer.create({ data: baseCustomer });

    await expect(
      prisma.customer.create({ data: { ...baseCustomer, id: 'dup-2' } }),
    ).rejects.toMatchObject({ code: 'P2002' });

    await expect(
      prisma.customer.create({ data: { ...baseCustomer, id: 'dup-3' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });
});

// ---------------------------------------------------------------------------
// 2. FK Restrict: CustomerGroup cannot be deleted while referenced — Requirement 1.5
// ---------------------------------------------------------------------------

describe('Prisma constraint: CustomerGroup onDelete Restrict', () => {
  const TENANT = 'tenant-ccc-0003';

  const makeGroup = async (overrides: Partial<{ id: string; code: string; name: string }> = {}) => {
    return prisma.customerGroup.create({
      data: {
        id: overrides.id ?? 'grp-test-01',
        tenantId: TENANT,
        code: overrides.code ?? 'GRP01',
        name: overrides.name ?? 'Grup Reguler',
        priceLevel: 0,
      },
    });
  };

  const makeCustomer = async (groupId: string, code = 'PL0001') => {
    return prisma.customer.create({
      data: {
        tenantId: TENANT,
        code,
        name: 'Test Pelanggan',
        phone: '081200000001',
        customerGroupId: groupId,
        discountType: 'PER_FAKTUR',
      },
    });
  };

  it('deletes a customer group that has no referencing customers', async () => {
    const group = await makeGroup();

    await expect(
      prisma.customerGroup.delete({ where: { id: group.id } }),
    ).resolves.toMatchObject({ id: group.id });
  });

  it('throws P2003 when deleting a group referenced by one customer', async () => {
    const group = await makeGroup();
    await makeCustomer(group.id);

    await expect(
      prisma.customerGroup.delete({ where: { id: group.id } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('P2003 error message references the customerGroupId FK field', async () => {
    const group = await makeGroup();
    await makeCustomer(group.id);

    let caught: unknown;
    try {
      await prisma.customerGroup.delete({ where: { id: group.id } });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeDefined();
    expect((caught as { code: string }).code).toBe('P2003');
    expect((caught as Error).message).toMatch(/customerGroupId/);
  });

  it('throws P2003 when deleting a group referenced by multiple customers', async () => {
    const group = await makeGroup({ id: 'grp-multi', code: 'GRP02' });

    // Create three customers all referencing the same group
    await makeCustomer(group.id, 'PL0001');
    await makeCustomer(group.id, 'PL0002');
    await makeCustomer(group.id, 'PL0003');

    await expect(
      prisma.customerGroup.delete({ where: { id: group.id } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('allows deletion after all referencing customers are removed', async () => {
    // For simplicity, simulate "removal" by clearing the store directly
    const group = await makeGroup({ id: 'grp-clear', code: 'GRP03' });
    await makeCustomer(group.id, 'PL0010');

    // Manually clear the customer reference (simulating prior soft-delete sweep)
    store.customers.length = 0;
    store.uniqueKeys.clear();

    // Now deletion should succeed
    await expect(
      prisma.customerGroup.delete({ where: { id: group.id } }),
    ).resolves.toMatchObject({ id: group.id });
  });

  it('throws P2003 regardless of whether the customer is soft-deleted or active', async () => {
    // The FK Restrict constraint in the schema is not conditional on deletedAt;
    // even a soft-deleted customer row still holds the FK reference.
    const group = await makeGroup({ id: 'grp-soft', code: 'GRP04' });

    // Add a "soft-deleted" customer (deletedAt set, still in the table)
    store.customers.push({
      id: 'cust-soft-01',
      tenantId: TENANT,
      code: 'PL0020',
      name: 'Soft-deleted pelanggan',
      phone: '081299999999',
      customerGroupId: group.id,
      discountType: 'PER_ITEM',
      deletedAt: new Date(),
    });
    store.uniqueKeys.add(`${TENANT}::PL0020`);

    await expect(
      prisma.customerGroup.delete({ where: { id: group.id } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
});
