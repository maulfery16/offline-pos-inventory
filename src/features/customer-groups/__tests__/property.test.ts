/**
 * Property-Based Tests — Master Data Grup Pelanggan (Customer Groups)
 *
 * Framework : vitest + fast-check
 * Scope     : Pure in-memory sort logic — no database, no Prisma.
 * Minimum   : 100 iterations per property.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import * as fc from 'fast-check';
import { sortCustomerGroups } from '../lib/sortCustomerGroups';

/* Feature: master-data-grup-pelanggan, Property 3: Table sort order */

interface GeneratedGroup {
  code: string;
  name: string;
  discount: number;
  priceLevel: number;
}

const customerGroupArbitrary = fc.record<GeneratedGroup>({
  code: fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
  name: fc.string({ minLength: 1, maxLength: 100 }),
  discount: fc.double({ min: 0, max: 100, noNaN: true }).map((n) => Math.round(n * 100) / 100),
  priceLevel: fc.integer({ min: 1, max: 999 }),
});

describe('Property 3 — Table sort order', () => {
  /**
   * Validates: Requirements 2.5
   * The table must display customer groups sorted by price_level ASC,
   * then code ASC (lexicographic) — mirroring the WDB query in
   * useCustomerGroups (Q.sortBy('price_level', Q.asc), Q.sortBy('code', Q.asc)).
   */
  it('sorted groups satisfy priceLevel asc, then code asc (lexicographic) for every consecutive pair', () => {
    fc.assert(
      fc.property(
        fc.array(customerGroupArbitrary, { minLength: 2, maxLength: 50 }),
        (groups) => {
          const sorted = sortCustomerGroups(groups);

          // Length and membership preserved
          expect(sorted).toHaveLength(groups.length);

          for (let i = 0; i < sorted.length - 1; i++) {
            const current = sorted[i];
            const next = sorted[i + 1];

            // priceLevel must be non-decreasing
            expect(current.priceLevel).toBeLessThanOrEqual(next.priceLevel);

            // If equal priceLevel, code must be lexicographically non-decreasing
            if (current.priceLevel === next.priceLevel) {
              expect(current.code <= next.code).toBe(true);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

/* Feature: master-data-grup-pelanggan, Property 6: Validation rejects all invalid inputs */

import { newCustomerGroupSchema } from '../schemas';

/**
 * Valid base — only one field is made invalid per generated case,
 * guaranteeing invalidity comes from the targeted mutation.
 */
const validBase = {
  code: 'REGULAR',
  name: 'Reguler',
  discount: 10,
  priceLevel: 1,
};

/** A generated case mutates exactly one field with an invalid value. */
interface InvalidCase {
  label: string;
  input: {
    code: string;
    name: string;
    discount: number;
    priceLevel: number;
  };
}

const invalidCodeArbitrary = fc.oneof(
  // empty code
  fc.constant(''),
  // lowercase code (prefix guarantees a lowercase letter; '_' or digits alone
  // are valid and would not make this an invalid case)
  fc.string({ minLength: 0, maxLength: 20 }).map((s) => `a${s.toLowerCase()}`),
  // code with special chars
  fc.string({ minLength: 1, maxLength: 20 }).map((s) => `${s}!`),
);

const invalidDiscountArbitrary = fc.oneof(
  // discount < 0
  fc.double({ min: -1000, max: -0.01, noNaN: true }).map((n) => Math.round(n * 100) / 100),
  // discount > 100
  fc.double({ min: 100.01, max: 10000, noNaN: true }).map((n) => Math.round(n * 100) / 100),
  // discount with 3+ decimals (base capped to 2 decimals, +0.005 forces a third decimal)
  fc.double({ min: 0, max: 99.99, noNaN: true }).map((n) => Math.round(n * 100) / 100 + 0.005),
);

const invalidPriceLevelArbitrary = fc.oneof(
  // priceLevel < 1
  fc.integer({ min: -1000, max: 0 }),
  // priceLevel > 999
  fc.integer({ min: 1000, max: 100000 }),
  // non-integer priceLevel
  fc.integer({ min: 1, max: 999 }).map((n) => n + 0.5),
);

const invalidCaseArbitrary: fc.Arbitrary<InvalidCase> = fc.oneof(
  invalidCodeArbitrary.map((code): InvalidCase => ({
    label: 'code',
    input: { ...validBase, code },
  })),
  invalidDiscountArbitrary.map((discount): InvalidCase => ({
    label: 'discount',
    input: { ...validBase, discount },
  })),
  invalidPriceLevelArbitrary.map((priceLevel): InvalidCase => ({
    label: 'priceLevel',
    input: { ...validBase, priceLevel },
  })),
);

describe('Property 6 — Validation rejects all invalid inputs', () => {
  /**
   * Validates: Requirements 3.4–3.8, 4.4, 4.5
   * Every invalid input (empty/lowercase/special-char code, discount
   * out of [0,100] or with 3+ decimals, priceLevel < 1, > 999, or
   * non-integer) must be rejected by newCustomerGroupSchema.safeParse()
   * with success: false and at least one issue.
   */
  it('safeParse rejects every generated invalid input with at least one issue', () => {
    fc.assert(
      fc.property(invalidCaseArbitrary, (testCase) => {
        const result = newCustomerGroupSchema.safeParse(testCase.input);
        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues.length).toBeGreaterThan(0);
          // The failing issue must come from the mutated field
          const mutatedField = testCase.label as 'code' | 'discount' | 'priceLevel';
          expect(
            result.error.issues.some((issue) => issue.path[0] === mutatedField),
          ).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });
});

/* Feature: master-data-grup-pelanggan, Property 7: Duplicate code rejection */

/* Feature: master-data-grup-pelanggan, Property 9: Soft delete prerequisite check */

/**
 * Property 9 — Soft delete prerequisite check
 *
 * Validates: Requirements 5.3, 5.4
 *
 * The DELETE /api/customer-groups/[id] handler
 * (src/app/api/customer-groups/[id]/route.ts) must:
 * - Return HTTP 400 and leave `deletedAt` null when one or more active
 *   customers reference the group (Requirement 5.4).
 * - Return HTTP 204 and set `deletedAt` to a timestamp when no active
 *   customers reference it (Requirement 5.3).
 *
 * The test invokes the real route handler with a genuine NextRequest
 * and a mocked Prisma client backed by an in-memory customerGroup store.
 * `customer.count` reflects the generated number of referencing customers.
 */

const buildDeleteRequest = (tenantId: string, groupId: string) =>
  new NextRequest(`http://localhost:3000/api/customer-groups/${groupId}`, {
    method: 'DELETE',
    headers: {
      authorization: `Bearer ${tenantId}`,
      'x-tenant-id': tenantId,
      'x-branch-id': 'branch-1',
      'x-device-id': 'device-1',
    },
  });

describe('Property 9 — Soft delete prerequisite check', () => {
  beforeEach(() => {
    store.codes.clear();
    store.groups.length = 0;
    store.customers.clear();
  });

  it('N > 0 referencing customers → 400 and deletedAt stays null; N === 0 → 204 and deletedAt set', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
        fc.integer({ min: 0, max: 10 }),
        async (tenantId, code, n) => {
          // Seed one group owned by the tenant
          const group: GroupRow = {
            id: `group-${code}-${n}`,
            tenantId,
            code,
            name: 'Grup Uji',
            discount: 0,
            priceLevel: 1,
            deletedAt: null,
          };
          store.groups.push(group);

          // Seed n customers referencing the group
          const customers = Array.from({ length: n }, (_, i) => ({
            id: `customer-${group.id}-${i}`,
            customerGroupId: group.id,
          }));
          store.customers.set(group.id, customers);

          const response = await DELETE(buildDeleteRequest(tenantId, group.id), {
            params: Promise.resolve({ id: group.id }),
          });

          const row = store.groups.find((g) => g.id === group.id)!;

          if (n > 0) {
            // Requirement 5.4 — blocked, no soft delete
            expect(response.status).toBe(400);
            const data = (await response.json()) as { error?: string };
            expect(data.error).toContain('masih digunakan');
            expect(row.deletedAt).toBeNull();
          } else {
            // Requirement 5.3 — soft delete applied
            expect(response.status).toBe(204);
            expect(row.deletedAt).toBeInstanceOf(Date);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
/**
 * Property 7 — Duplicate code rejection
 *
 * Validates: Requirements 3.13, 6.1, 6.2, 6.3
 *
 * The uniqueness check lives in the POST /api/customer-groups route handler
 * (src/app/api/customer-groups/route.ts): the handler normalizes code with
 * `.trim().toUpperCase()`, then relies on the Prisma unique constraint
 * `@@unique([tenantId, code])` (schema.prisma). A constraint violation
 * (P2002) is translated into HTTP 409 with error "Kode sudah digunakan".
 *
 * Because codes are always stored uppercase, comparing any case variation
 * of an existing code is effectively case-insensitive. The test invokes the
 * real route handler directly (no HTTP server) with a mocked Prisma client
 * that simulates the unique constraint faithfully.
 */

import { POST } from '@/app/api/customer-groups/route';
import { DELETE } from '@/app/api/customer-groups/[id]/route';
// `vi.hoisted` runs before the prisma mock factory below.
const store = vi.hoisted(() => {
  interface GroupRow {
    id: string;
    tenantId: string;
    code: string;
    name: string;
    discount: number;
    priceLevel: number;
    deletedAt: Date | null;
  }
  const state = {
    codes: new Set<string>(),
    groups: [] as GroupRow[],
    // customers referencing a group, per customerGroupId
    customers: new Map<string, { id: string; customerGroupId: string }[]>(),
  };
  return state;
});

interface GroupRow {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  discount: number;
  priceLevel: number;
  deletedAt: Date | null;
}

vi.mock('@/core/db/prisma', () => ({
  prisma: {
    customerGroup: {
      create: async ({ data }: { data: { tenantId: string; code: string; name: string; discount: unknown; priceLevel: number } }) => {
        const key = `${data.tenantId}::${data.code.toUpperCase()}`;
        if (store.codes.has(key)) {
          throw Object.assign(new Error('Unique constraint failed on the fields: (`tenantId`, `code`)'), {
            code: 'P2002',
            clientVersion: '5.14.0',
          });
        }
        store.codes.add(key);
        const row: GroupRow = {
          id: `generated-${store.codes.size}`,
          tenantId: data.tenantId,
          code: data.code,
          name: data.name,
          discount: data.discount as number,
          priceLevel: data.priceLevel,
          deletedAt: null,
        };
        store.groups.push(row);
        return {
          ...row,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      findFirst: async ({ where }: { where: { id: string; tenantId: string; deletedAt: null } }) => {
        return (
          store.groups.find(
            (g) =>
              g.id === where.id &&
              g.tenantId === where.tenantId &&
              (where.deletedAt === null ? g.deletedAt === null : true),
          ) ?? null
        );
      },
      update: async ({ where, data }: { where: { id: string }; data: { deletedAt?: Date } }) => {
        const row = store.groups.find((g) => g.id === where.id);
        if (!row) {
          throw Object.assign(new Error('Record to update not found.'), {
            code: 'P2025',
            clientVersion: '5.14.0',
          });
        }
        if (data.deletedAt !== undefined) row.deletedAt = data.deletedAt;
        return { ...row, updatedAt: new Date() };
      },
      updateMany: async ({ where, data }: { where: { id: string; tenantId: string }; data: { deletedAt?: Date } }) => {
        const row = store.groups.find((g) => g.id === where.id && g.tenantId === where.tenantId);
        if (!row) return { count: 0 };
        if (data.deletedAt !== undefined) row.deletedAt = data.deletedAt;
        return { count: 1 };
      },
    },
    customer: {
      count: async ({ where }: { where: { customerGroupId: string } }) => {
        const customers = store.customers.get(where.customerGroupId) ?? [];
        return customers.length;
      },
    },
    device: {
      findFirst: async () => ({ id: 'device-1' }),
    },
  },
}));

// The route guard verifies the token and compares it with the headers.
// The tenant is the token; branch/device are fixed.
vi.mock('@/core/auth', () => ({
  verifyJWT: async (token: string) => ({
    tenantId: token,
    branchId: 'branch-1',
    deviceId: 'device-1',
    role: 'admin',
  }),
}));

const buildPostRequest = (tenantId: string, body: unknown) =>
  new NextRequest('http://localhost:3000/api/customer-groups', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${tenantId}`,
      'x-tenant-id': tenantId,
      'x-branch-id': 'branch-1',
      'x-device-id': 'device-1',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

describe('Property 7 — Duplicate code rejection', () => {
  beforeEach(() => {
    store.codes.clear();
    store.groups.length = 0;
    store.customers.clear();
  });

  it('any case variation of an existing code is rejected with 409 and "sudah digunakan"', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
        fc.constantFrom('LOWER' as const, 'UPPER' as const, 'MIXED' as const),
        fc.uuid(),
        async (baseCode, caseVariation, tenantId) => {
          // Generate the case variation of the base code
          let duplicateCode: string = baseCode;
          switch (caseVariation) {
            case 'LOWER':
              duplicateCode = baseCode.toLowerCase();
              break;
            case 'UPPER':
              duplicateCode = baseCode.toUpperCase();
              break;
            case 'MIXED':
              duplicateCode = baseCode
                .split('')
                .map((c, i) => (i % 2 === 0 ? c.toLowerCase() : c))
                .join('');
              break;
          }

          // Create the first group with the original code — must succeed (201)
          const firstResponse = await POST(
            buildPostRequest(tenantId, {
              code: baseCode,
              name: 'Grup Original',
              discount: 0,
              priceLevel: 1,
            }),
          );
          expect(firstResponse.status).toBe(201);

          // Attempt to create a duplicate with the case variation
          const duplicateResponse = await POST(
            buildPostRequest(tenantId, {
              code: duplicateCode,
              name: 'Grup Duplikat',
              discount: 5,
              priceLevel: 2,
            }),
          );

          // Always rejected with 409 and the exact user-facing message
          expect(duplicateResponse.status).toBe(409);
          const data = (await duplicateResponse.json()) as { error?: string };
          expect(data.error).toContain('sudah digunakan');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('the same code in a different tenant is allowed (uniqueness scoped per tenant)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
        fc.uuid(),
        fc.uuid(),
        async (baseCode, tenantA, tenantB) => {
          fc.pre(tenantA !== tenantB);

          const first = await POST(
            buildPostRequest(tenantA, { code: baseCode, name: 'A', discount: 0, priceLevel: 1 }),
          );
          expect(first.status).toBe(201);

          const second = await POST(
            buildPostRequest(tenantB, { code: baseCode.toLowerCase(), name: 'B', discount: 0, priceLevel: 1 }),
          );
          expect(second.status).toBe(201);
        },
      ),
      { numRuns: 100 },
    );
  });
});

/* Feature: master-data-grup-pelanggan, Property 11: Backend range validation */

/**
 * Property 11 — Backend range validation
 *
 * Validates: Requirements 7.7, 7.8
 *
 * The POST /api/customer-groups route handler must reject out-of-range
 * values with HTTP 400 before any Prisma write occurs:
 * - discount outside [0.00, 100.00] (Requirement 7.7)
 * - priceLevel not an integer in [1, 999] (Requirement 7.8)
 *
 * All other fields stay valid so the 400 is attributable to the
 * mutated field alone. The mocked Prisma `create` must never run.
 */

describe('Property 11 — Backend range validation', () => {
  beforeEach(() => {
    store.codes.clear();
    store.groups.length = 0;
    store.customers.clear();
  });

  it('invalid discount (negative or > 100) always returns 400 and never creates a record', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.oneof(
          // negative discount
          fc.double({ min: -1000, max: -0.01, noNaN: true }).map((n) => Math.round(n * 100) / 100),
          // discount above 100
          fc.double({ min: 100.01, max: 10000, noNaN: true }).map((n) => Math.round(n * 100) / 100),
        ),
        async (tenantId, discount) => {
          const groupsBefore = store.groups.length;

          const response = await POST(
            buildPostRequest(tenantId, {
              code: 'VALID',
              name: 'Valid Name',
              discount,
              priceLevel: 1,
            }),
          );

          // Requirement 7.7 — rejected with 400 and an error message
          expect(response.status).toBe(400);
          const data = (await response.json()) as { error?: string };
          expect(data.error).toBeTruthy();

          // Prisma create never reached — store untouched
          expect(store.groups).toHaveLength(groupsBefore);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('invalid priceLevel (< 1, > 999, or non-integer) always returns 400 and never creates a record', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.oneof(
          // priceLevel below 1
          fc.integer({ min: -1000, max: 0 }),
          // priceLevel above 999
          fc.integer({ min: 1000, max: 100000 }),
          // non-integer priceLevel
          fc.integer({ min: 1, max: 999 }).map((n) => n + 0.5),
        ),
        async (tenantId, priceLevel) => {
          const groupsBefore = store.groups.length;

          const response = await POST(
            buildPostRequest(tenantId, {
              code: 'VALID',
              name: 'Valid Name',
              discount: 5,
              priceLevel,
            }),
          );

          // Requirement 7.8 — rejected with 400 and an error message
          expect(response.status).toBe(400);
          const data = (await response.json()) as { error?: string };
          expect(data.error).toBeTruthy();

          // Prisma create never reached — store untouched
          expect(store.groups).toHaveLength(groupsBefore);
        },
      ),
      { numRuns: 50 },
    );
  });
});

/* Feature: master-data-grup-pelanggan, Property 7: Duplicate code rejection */


/* Feature: master-data-grup-pelanggan, Property 10: Discount calculation formula */

import { calculateDiscount } from '../lib/calculateDiscount';

/**
 * Property 10 — Discount calculation formula
 *
 * Validates: Requirements 9.4, 9.6
 *
 * The POS applies a customer group's discount percentage to the cart
 * subtotal. The helper (src/features/customer-groups/lib/calculateDiscount.ts)
 * must compute:
 *   discountedSubtotal = Math.round(subtotal * (1 - discount / 100))
 *   discountAmount    = subtotal - discountedSubtotal
 *
 * Invariants for any subtotal in [1000, 10000000] rupiah and any
 * discount in [0.00, 100.00] (2 decimals):
 * - discountedSubtotal >= 0
 * - discountedSubtotal <= subtotal
 * - discountAmount >= 0
 * - discountAmount <= subtotal
 */
describe('Property 10 — Discount calculation formula', () => {
  it('calculateDiscount matches the expected formula and satisfies all invariants', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 10000000 }),
        fc
          .double({ min: 0, max: 100, noNaN: true })
          .map((n) => Math.round(n * 100) / 100),
        (subtotal, discount) => {
          // Expected values per the spec formula
          const expectedDiscountedSubtotal = Math.round(subtotal * (1 - discount / 100));
          const expectedDiscountAmount = subtotal - expectedDiscountedSubtotal;

          const { discountedSubtotal, discountAmount } = calculateDiscount(subtotal, discount);

          // Formula match (Requirement 9.6)
          expect(discountedSubtotal).toBe(expectedDiscountedSubtotal);
          expect(discountAmount).toBe(expectedDiscountAmount);

          // Invariants (Requirement 9.4)
          expect(discountedSubtotal).toBeGreaterThanOrEqual(0);
          expect(discountedSubtotal).toBeLessThanOrEqual(subtotal);
          expect(discountAmount).toBeGreaterThanOrEqual(0);
          expect(discountAmount).toBeLessThanOrEqual(subtotal);
        },
      ),
      { numRuns: 100 },
    );
  });
});
