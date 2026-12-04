/** Feature: master-pelanggan, Task 12.2 */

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
 *   8. Sync pull shape — inline mapCustomer maps Prisma record to WDB snake_case
 *
 * Requirements: 2.8, 6.2, 8.2, 8.3, 10.1
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Customer } from '@prisma/client';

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
    provinsiId: string | null;
    kabupatenId: string | null;
    kecamatanId: string | null;
    kelurahanId: string | null;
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
          provinsiId?: string | null;
          kabupatenId?: string | null;
          kecamatanId?: string | null;
          kelurahanId?: string | null;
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
          provinsiId: data.provinsiId ?? null,
          kabupatenId: data.kabupatenId ?? null,
          kecamatanId: data.kecamatanId ?? null,
          kelurahanId: data.kelurahanId ?? null,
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
          provinsiId: string | null;
          kabupatenId: string | null;
          kecamatanId: string | null;
          kelurahanId: string | null;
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
  provinsiId: null,
  kabupatenId: null,
  kecamatanId: null,
  kelurahanId: null,
};

/** Inline mapCustomer — mirrors design.md §3.4 */
function mapCustomer(c: Customer) {
  return {
    id: c.id,
    tenant_id: c.tenantId,
    code: c.code,
    name: c.name,
    address: c.address,
    phone: c.phone,
    email: c.email,
    provinsi_id: c.provinsiId,
    kabupaten_id: c.kabupatenId,
    kecamatan_id: c.kecamatanId,
    kelurahan_id: c.kelurahanId,
    customer_group_id: c.customerGroupId,
    discount_type: c.discountType,
    created_at: c.createdAt.getTime(),
    updated_at: c.updatedAt.getTime(),
    deleted_at: c.deletedAt?.getTime() ?? null,
  };
}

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

// ---------------------------------------------------------------------------
// 8. Sync pull data shape — Requirement 10.1
// ---------------------------------------------------------------------------

describe('8. Sync pull shape: mapCustomer produces correct WDB snake_case record', () => {
  it('maps camelCase Prisma record to snake_case WDB record with ms timestamps', async () => {
    const created = await createCustomer(TENANT, {
      ...validInput,
      provinsiId: '32',
      kabupatenId: '3201',
      kecamatanId: '320101',
      kelurahanId: '3201010001',
    });

    const mapped = mapCustomer(created as Customer);

    expect(mapped.id).toBe(created.id);
    expect(mapped.tenant_id).toBe(TENANT);
    expect(mapped.code).toBe(created.code);
    expect(mapped.name).toBe(created.name);
    expect(mapped.phone).toBe(created.phone);
    expect(mapped.provinsi_id).toBe('32');
    expect(mapped.kabupaten_id).toBe('3201');
    expect(mapped.kecamatan_id).toBe('320101');
    expect(mapped.kelurahan_id).toBe('3201010001');
    expect(mapped.customer_group_id).toBe(GROUP_ID);
    expect(mapped.discount_type).toBe('PER_ITEM');
    expect(typeof mapped.created_at).toBe('number');
    expect(typeof mapped.updated_at).toBe('number');
    expect(mapped.deleted_at).toBeNull();
  });

  it('maps deletedAt to ms timestamp when record is soft-deleted', async () => {
    const created = await createCustomer(TENANT, validInput);
    const deleted = await softDeleteCustomer(TENANT, created.id);

    const mapped = mapCustomer(deleted! as Customer);

    expect(typeof mapped.deleted_at).toBe('number');
    expect(mapped.deleted_at).toBeGreaterThan(0);
  });

  it('preserves all wilayah fields as null when not set', async () => {
    const created = await createCustomer(TENANT, validInput); // all wilayah null
    const mapped = mapCustomer(created as Customer);

    expect(mapped.provinsi_id).toBeNull();
    expect(mapped.kabupaten_id).toBeNull();
    expect(mapped.kecamatan_id).toBeNull();
    expect(mapped.kelurahan_id).toBeNull();
  });

  it('round-trips: mapCustomer output preserves id for idempotent upsert', async () => {
    const created = await createCustomer(TENANT, validInput);
    const mapped = mapCustomer(created as Customer);

    // id is preserved exactly — WDB upsert key
    expect(mapped.id).toBe(created.id);
  });
});
