/** Feature: master-customers, Task 12.2 */

/**
 * Smoke test: full customer lifecycle using mocked Prisma.
 *
 * Covers (no live DB):
 *   1. Create   — createCustomer generates PL0001 for a fresh tenant
 *   2. List     — buildCustomerWhere returns tenantId + deletedAt:null clause
 *   3. Search   — buildCustomerWhere with q includes OR over 4 fields
 *   4. Update   — updateCustomer strips code, writes updated fields
 *   5. Next-code after create — generateNextCode(['PL0001']) → 'PL0002'
 *   6. Soft delete — softDeleteCustomer sets deletedAt timestamp
 *   7. 404 after delete — updateCustomer on soft-deleted record throws NOT_FOUND
 *
 * Requirements: 2.8, 6.2, 8.2, 8.3, 10.1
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
    address: string | null;
    phone: string;
    email: string | null;
    provinceId: string | null;
    regencyId: string | null;
    districtId: string | null;
    villageId: string | null;
    customerGroupId: string;
    discountType: 'PER_ITEM' | 'PER_FAKTUR';
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
  }

  const rows: CustomerRow[] = [];
  const usedCodes = new Set<string>(); // "tenantId::code"

  return { rows, usedCodes };
});

// ---------------------------------------------------------------------------
// Prisma mock — mirrors the subset used by handlers.ts
// ---------------------------------------------------------------------------

vi.mock('@/core/db/prisma', () => ({
  prisma: {
    $queryRaw: async (_query: unknown, ...values: unknown[]) => {
      const tenantId = values[0] as string;
      let max = 0;
      for (const row of store.rows) {
        if (row.tenantId !== tenantId) continue;
        const match = /^PL(\d{1,9})$/.exec(row.code);
        if (match) max = Math.max(max, Number.parseInt(match[1], 10));
      }
      return [{ max }];
    },
    customer: {
      findMany: async ({
        where,
        select,
      }: {
        where?: {
          tenantId?: string;
          id?: string;
          deletedAt?: null;
        };
        select?: Record<string, boolean>;
      }) => {
        let result = [...store.rows];

        if (where?.tenantId) result = result.filter((r) => r.tenantId === where.tenantId);
        if (where?.id) result = result.filter((r) => r.id === where.id);
        if ('deletedAt' in (where ?? {}) && where?.deletedAt === null) {
          result = result.filter((r) => r.deletedAt === null);
        }

        if (select) {
          return result.map((r) => {
            const out: Record<string, unknown> = {};
            for (const k of Object.keys(select)) {
              out[k] = (r as unknown as Record<string, unknown>)[k];
            }
            return out;
          });
        }
        return result;
      },

      findFirst: async ({
        where,
      }: {
        where: { id: string; tenantId: string; deletedAt: null };
      }) => {
        return (
          store.rows.find(
            (r) =>
              r.id === where.id &&
              r.tenantId === where.tenantId &&
              r.deletedAt === null,
          ) ?? null
        );
      },

      findUnique: async ({ where }: { where: { id: string } }) => {
        return store.rows.find((r) => r.id === where.id) ?? null;
      },

      create: async ({
        data,
      }: {
        data: {
          id?: string;
          tenantId: string;
          code: string;
          name: string;
          address?: string | null;
          phone: string;
          email?: string | null;
          provinceId?: string | null;
          regencyId?: string | null;
          districtId?: string | null;
          villageId?: string | null;
          customerGroupId: string;
          discountType: 'PER_ITEM' | 'PER_FAKTUR';
        };
      }) => {
        const key = `${data.tenantId}::${data.code}`;
        if (store.usedCodes.has(key)) {
          throw Object.assign(
            new Error('Unique constraint failed on the fields: (`tenantId`,`code`)'),
            { code: 'P2002', clientVersion: '5.14.0', meta: { target: ['tenantId', 'code'] } },
          );
        }
        store.usedCodes.add(key);
        const now = new Date();
        const row = {
          id: data.id ?? `cust-${store.rows.length + 1}`,
          tenantId: data.tenantId,
          code: data.code,
          name: data.name,
          address: data.address ?? null,
          phone: data.phone,
          email: data.email ?? null,
          provinceId: data.provinceId ?? null,
          regencyId: data.regencyId ?? null,
          districtId: data.districtId ?? null,
          villageId: data.villageId ?? null,
          customerGroupId: data.customerGroupId,
          discountType: data.discountType,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        store.rows.push(row);
        return { ...row };
      },

      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<{
          name: string;
          address: string | null;
          phone: string;
          email: string | null;
          provinceId: string | null;
          regencyId: string | null;
          districtId: string | null;
          villageId: string | null;
          customerGroupId: string;
          discountType: 'PER_ITEM' | 'PER_FAKTUR';
          deletedAt: Date;
        }>;
      }) => {
        const row = store.rows.find((r) => r.id === where.id);
        if (!row) {
          throw Object.assign(new Error('Record to update not found.'), { code: 'P2025' });
        }
        Object.assign(row, { ...data, updatedAt: new Date() });
        return { ...row };
      },

      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; tenantId: string; deletedAt: null };
        data: { deletedAt: Date };
      }) => {
        const matches = store.rows.filter(
          (r) => r.id === where.id && r.tenantId === where.tenantId && r.deletedAt === null,
        );
        for (const r of matches) {
          r.deletedAt = data.deletedAt;
          r.updatedAt = new Date();
        }
        return { count: matches.length };
      },
    },
  },
}));

// ---------------------------------------------------------------------------
// Import under test
// ---------------------------------------------------------------------------

import {
  generateNextCode,
  buildCustomerWhere,
  createCustomer,
  updateCustomer,
  softDeleteCustomer,
} from '../handlers';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TENANT = 'tenant-smoke-0001';
const GROUP_ID = 'aaaaaaaa-0000-0000-0000-000000000001';

const validInput = {
  name: 'Budi Santoso',
  phone: '081234567890',
  customerGroupId: GROUP_ID,
  discountType: 'PER_ITEM' as const,
  address: null,
  email: null,
  provinceId: null,
  regencyId: null,
  districtId: null,
  villageId: null,
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  store.rows.length = 0;
  store.usedCodes.clear();
});

// ---------------------------------------------------------------------------
// 1. Create — Requirement 2.8
// ---------------------------------------------------------------------------

describe('1. Create: auto-generates PL0001 for first customer', () => {
  it('returns a customer with code PL0001 when no prior customers exist', async () => {
    const customer = await createCustomer(TENANT, validInput);

    expect(customer.code).toBe('PL0001');
    expect(customer.tenantId).toBe(TENANT);
    expect(customer.name).toBe('Budi Santoso');
  });

  it('generates PL0002 for the second customer', async () => {
    await createCustomer(TENANT, validInput);
    const second = await createCustomer(TENANT, { ...validInput, phone: '081200000002' });

    expect(second.code).toBe('PL0002');
  });
});

// ---------------------------------------------------------------------------
// 2. List — Requirement 6.2
// ---------------------------------------------------------------------------

describe('2. List: buildCustomerWhere returns correct clause', () => {
  it('includes tenantId and deletedAt:null in where clause', () => {
    const where = buildCustomerWhere(TENANT);

    expect(where.tenantId).toBe(TENANT);
    expect(where.deletedAt).toBeNull();
  });

  it('does not include OR clause when no search query', () => {
    const where = buildCustomerWhere(TENANT);

    expect(where.OR).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 3. Search — Requirement 6.2
// ---------------------------------------------------------------------------

describe('3. Search: buildCustomerWhere with q includes OR over 4 fields', () => {
  it('adds OR clause covering code, name, phone, email', () => {
    const where = buildCustomerWhere(TENANT, 'Budi');

    expect(where.OR).toBeDefined();
    expect(where.OR).toHaveLength(4);

    const fields = (where.OR as Array<Record<string, unknown>>).map((c) => Object.keys(c)[0]);
    expect(fields).toContain('code');
    expect(fields).toContain('name');
    expect(fields).toContain('phone');
    expect(fields).toContain('email');
  });

  it('each OR condition uses contains with mode insensitive', () => {
    const where = buildCustomerWhere(TENANT, 'budi');

    for (const clause of where.OR as Array<Record<string, { contains: string; mode: string }>>) {
      const field = Object.values(clause)[0];
      expect(field.contains).toBe('budi');
      expect(field.mode).toBe('insensitive');
    }
  });

  it('trims whitespace-only q and returns no OR clause', () => {
    const where = buildCustomerWhere(TENANT, '   ');

    expect(where.OR).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 4. Update — Requirement 6.2
// ---------------------------------------------------------------------------

describe('4. Update: strips code and writes updated fields', () => {
  it('updates name and phone; code remains unchanged', async () => {
    const created = await createCustomer(TENANT, validInput);

    const updated = await updateCustomer(TENANT, created.id, {
      name: 'Siti Rahayu',
      phone: '081299990001',
      customerGroupId: GROUP_ID,
      discountType: 'PER_FAKTUR',
    });

    expect(updated.name).toBe('Siti Rahayu');
    expect(updated.phone).toBe('081299990001');
    expect(updated.discountType).toBe('PER_FAKTUR');
    // code must NOT change
    expect(updated.code).toBe(created.code);
  });
});

// ---------------------------------------------------------------------------
// 5. Next-code after create — Requirement 2.8
// ---------------------------------------------------------------------------

describe('5. generateNextCode: increments from existing codes', () => {
  it("generateNextCode(['PL0001']) returns 'PL0002'", () => {
    expect(generateNextCode(['PL0001'])).toBe('PL0002');
  });

  it("generateNextCode(['PL9999']) returns 'PL10000' (overflows 4 digits)", () => {
    expect(generateNextCode(['PL9999'])).toBe('PL10000');
  });

  it('generateNextCode([]) returns PL0001', () => {
    expect(generateNextCode([])).toBe('PL0001');
  });
});

// ---------------------------------------------------------------------------
// 6. Soft delete — Requirement 8.2, 8.3
// ---------------------------------------------------------------------------

describe('6. Soft delete: sets deletedAt timestamp', () => {
  it('returns the record with deletedAt filled after soft delete', async () => {
    const created = await createCustomer(TENANT, validInput);
    const deleted = await softDeleteCustomer(TENANT, created.id);

    expect(deleted).not.toBeNull();
    expect(deleted!.deletedAt).toBeInstanceOf(Date);
    expect(deleted!.id).toBe(created.id);
  });

  it('returns null when soft-deleting a non-existent id', async () => {
    const result = await softDeleteCustomer(TENANT, 'does-not-exist');

    expect(result).toBeNull();
  });

  it('is idempotent: second soft delete returns null (already deleted)', async () => {
    const created = await createCustomer(TENANT, validInput);
    await softDeleteCustomer(TENANT, created.id);

    // Second call — record is already soft-deleted; updateMany matches 0 rows
    const second = await softDeleteCustomer(TENANT, created.id);
    expect(second).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 7. NOT_FOUND after delete — Requirement 8.3
// ---------------------------------------------------------------------------

describe('7. Update after soft delete: throws NOT_FOUND', () => {
  it('updateCustomer on a soft-deleted record throws Error("NOT_FOUND")', async () => {
    const created = await createCustomer(TENANT, validInput);
    await softDeleteCustomer(TENANT, created.id);

    await expect(
      updateCustomer(TENANT, created.id, { name: 'Ghost' }),
    ).rejects.toThrow('NOT_FOUND');
  });
});
