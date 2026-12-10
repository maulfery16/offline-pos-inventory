/** Feature: master-pelanggan, Property 9 */

/**
 * Property-Based Test: Migrasi backfill mempertahankan data
 *
 * Validates: Requirements 1.3, 1.4
 *
 * Tests the backfill logic as a pure function (no live DB required).
 * Uses fast-check with ≥100 iterations per property.
 *
 * Properties asserted:
 *   1. retained.length + quarantined.length === input.length  (no data lost)
 *   2. Every retained row has non-null tenantId
 *   3. Every retained row has non-null name
 *   4. Every retained row has non-null phone
 *   5. Every retained row has non-null discountType
 *   6. Per-tenant codes are unique (no duplicate [tenantId, code])
 *   7. Each quarantined row is in quarantine because its group was invalid/missing
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { generateNextCode } from '../handlers';

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

interface PreMigrationCustomer {
  id: string;
  tenantId: string | null;
  customerGroupId: string | null;
  name: string | null;
  phone: string | null;
  discountType: string | null;
}

interface CustomerGroup {
  id: string;
  tenantId: string | null;
}

interface PostMigrationCustomer {
  id: string;
  tenantId: string;
  customerGroupId: string;
  code: string;
  name: string;
  phone: string;
  discountType: string;
}

interface BackfillResult {
  retained: PostMigrationCustomer[];
  quarantined: PreMigrationCustomer[];
}

// ---------------------------------------------------------------------------
// Pure backfill function (mirrors migration.sql logic)
// ---------------------------------------------------------------------------

function runBackfill(
  customers: PreMigrationCustomer[],
  groups: CustomerGroup[],
): BackfillResult {
  const groupMap = new Map<string, CustomerGroup>(
    groups.map((g) => [g.id, g]),
  );

  const retained: PostMigrationCustomer[] = [];
  const quarantined: PreMigrationCustomer[] = [];

  // Tracks assigned codes per tenant incrementally so generateNextCode stays
  // O(1) per row using the already-known sequence.
  const codesByTenant = new Map<string, string[]>();

  for (const customer of customers) {
    // Step 1: resolve tenantId — own or inherited from group
    let resolvedTenantId: string | null = customer.tenantId;

    const group =
      customer.customerGroupId !== null
        ? groupMap.get(customer.customerGroupId)
        : undefined;

    if (resolvedTenantId === null && group && group.tenantId !== null) {
      resolvedTenantId = group.tenantId;
    }

    // Step 2: quarantine if group is missing/invalid or tenantId still null
    const groupInvalid =
      customer.customerGroupId === null ||
      !group ||
      group.tenantId === null;

    if (resolvedTenantId === null || groupInvalid) {
      quarantined.push(customer);
      continue;
    }

    // Step 3: assign unique PL code per tenant
    const existing = codesByTenant.get(resolvedTenantId) ?? [];
    const code = generateNextCode(existing);
    existing.push(code);
    codesByTenant.set(resolvedTenantId, existing);

    // Step 4: apply placeholders for nullable fields
    retained.push({
      id: customer.id,
      tenantId: resolvedTenantId,
      customerGroupId: customer.customerGroupId!,
      code,
      name: customer.name ?? 'Pelanggan (backfill)',
      phone: customer.phone ?? '0000000000',
      discountType: customer.discountType ?? 'PER_FAKTUR',
    });
  }

  return { retained, quarantined };
}

// ---------------------------------------------------------------------------
// fast-check generators
// ---------------------------------------------------------------------------

/** Pool of tenant UUIDs (small pool so rows share tenants — more interesting) */
const tenantPoolArb = fc
  .array(fc.uuid(), { minLength: 1, maxLength: 5 })
  .map((arr) => Array.from(new Set(arr))) // deduplicate
  .filter((arr) => arr.length >= 1);

/** Pool of group UUIDs */
const groupPoolArb = fc
  .array(fc.uuid(), { minLength: 0, maxLength: 8 })
  .map((arr) => Array.from(new Set(arr)));

/** Build a CustomerGroup array from pools */
const groupsArb = (
  groupIds: string[],
  tenantIds: string[],
): fc.Arbitrary<CustomerGroup[]> =>
  fc.array(
    fc.record({
      id: fc.constantFrom(...(groupIds.length > 0 ? groupIds : ['g-fallback'])),
      // ~25% null to generate invalid groups
      tenantId: fc.option(fc.constantFrom(...tenantIds), { nil: null, freq: 3 }),
    }),
    { minLength: 0, maxLength: groupIds.length },
  );

/** Build a PreMigrationCustomer array */
const customersArb = (
  groupIds: string[],
  tenantIds: string[],
): fc.Arbitrary<PreMigrationCustomer[]> =>
  fc.array(
    fc.record({
      id: fc.uuid(),
      // ~30% null — will need to inherit from group
      tenantId: fc.option(fc.constantFrom(...tenantIds), { nil: null, freq: 3 }),
      // ~20% null group, rest pick from pool or unknown uuid
      customerGroupId: fc.option(
        groupIds.length > 0
          ? fc.oneof(fc.constantFrom(...groupIds), fc.uuid())
          : fc.uuid(),
        { nil: null, freq: 4 },
      ),
      name: fc.option(
        fc.string({ minLength: 1, maxLength: 50 }).filter(
          (s) => s.trim().length > 0,
        ),
        { nil: null, freq: 3 },
      ),
      phone: fc.option(fc.stringMatching(/^08\d{8,11}$/), { nil: null, freq: 3 }),
      discountType: fc.option(
        fc.constantFrom<string>('PER_ITEM', 'PER_FAKTUR'),
        { nil: null, freq: 3 },
      ),
    }),
    { minLength: 0, maxLength: 60 },
  );

/**
 * Combined arbitrary: produces { customers, groups } with shared ID pools.
 * Using fc.chain to keep pools consistent across the two arrays.
 */
const backfillScenarioArb = tenantPoolArb.chain((tenantIds) =>
  groupPoolArb.chain((groupIds) =>
    fc
      .tuple(
        groupsArb(groupIds, tenantIds),
        customersArb(groupIds, tenantIds),
      )
      .map(([groups, customers]) => ({ groups, customers })),
  ),
);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Property 9: runBackfill preserves data integrity', () => {
  /**
   * Property 1: No data is lost — every input row ends up in exactly one of
   * retained or quarantined.
   */
  it('P9.1: retained + quarantined === total input (no data lost)', () => {
    fc.assert(
      fc.property(backfillScenarioArb, ({ groups, customers }) => {
        const { retained, quarantined } = runBackfill(customers, groups);
        expect(retained.length + quarantined.length).toBe(customers.length);
      }),
      { numRuns: 200 },
    );
  });

  /**
   * Property 2: Every retained row has a non-null tenantId.
   */
  it('P9.2: every retained row has non-null tenantId', () => {
    fc.assert(
      fc.property(backfillScenarioArb, ({ groups, customers }) => {
        const { retained } = runBackfill(customers, groups);
        for (const row of retained) {
          expect(row.tenantId).not.toBeNull();
          expect(typeof row.tenantId).toBe('string');
          expect(row.tenantId.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });

  /**
   * Property 3: Every retained row has a non-null, non-empty name.
   * Rows with null name get the placeholder 'Pelanggan (backfill)'.
   */
  it('P9.3: every retained row has non-null name (placeholder if was null)', () => {
    fc.assert(
      fc.property(backfillScenarioArb, ({ groups, customers }) => {
        const { retained } = runBackfill(customers, groups);
        for (const row of retained) {
          expect(row.name).not.toBeNull();
          expect(row.name.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });

  /**
   * Property 4: Every retained row has a non-null phone.
   * Rows with null phone get '0000000000'.
   */
  it('P9.4: every retained row has non-null phone (placeholder if was null)', () => {
    fc.assert(
      fc.property(backfillScenarioArb, ({ groups, customers }) => {
        const { retained } = runBackfill(customers, groups);
        for (const row of retained) {
          expect(row.phone).not.toBeNull();
          expect(row.phone.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });

  /**
   * Property 5: Every retained row has a non-null discountType.
   * Null discountType gets defaulted to 'PER_FAKTUR'.
   */
  it('P9.5: every retained row has non-null discountType', () => {
    fc.assert(
      fc.property(backfillScenarioArb, ({ groups, customers }) => {
        const { retained } = runBackfill(customers, groups);
        for (const row of retained) {
          expect(row.discountType).not.toBeNull();
          expect(['PER_ITEM', 'PER_FAKTUR']).toContain(row.discountType);
        }
      }),
      { numRuns: 200 },
    );
  });

  /**
   * Property 6: Per-tenant codes are unique — no two retained rows share
   * the same [tenantId, code] pair.
   */
  it('P9.6: per-tenant codes are unique (no duplicate [tenantId, code])', () => {
    fc.assert(
      fc.property(backfillScenarioArb, ({ groups, customers }) => {
        const { retained } = runBackfill(customers, groups);
        const seen = new Set<string>();
        for (const row of retained) {
          const key = `${row.tenantId}::${row.code}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }),
      { numRuns: 200 },
    );
  });

  /**
   * Property 7: Each quarantined row is in quarantine because its group was
   * invalid or missing (group not found, group.tenantId is null, or
   * customerGroupId is null) or its own tenantId cannot be resolved.
   */
  it('P9.7: quarantined rows have invalid/missing group reference', () => {
    fc.assert(
      fc.property(backfillScenarioArb, ({ groups, customers }) => {
        const groupMap = new Map(groups.map((g) => [g.id, g]));
        const { quarantined } = runBackfill(customers, groups);

        for (const row of quarantined) {
          const group =
            row.customerGroupId !== null
              ? groupMap.get(row.customerGroupId)
              : undefined;

          const groupInvalid =
            row.customerGroupId === null ||
            !group ||
            group.tenantId === null;

          const canInheritTenant =
            row.customerGroupId !== null &&
            !!group &&
            group.tenantId !== null;

          const wouldHaveNoTenant =
            row.tenantId === null && !canInheritTenant;

          expect(groupInvalid || wouldHaveNoTenant).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  // ---------------------------------------------------------------------------
  // Deterministic example tests (edge cases)
  // ---------------------------------------------------------------------------

  it('example: empty input → empty retained and quarantined', () => {
    const result = runBackfill([], []);
    expect(result.retained).toHaveLength(0);
    expect(result.quarantined).toHaveLength(0);
  });

  it('example: null customerGroupId → quarantined', () => {
    const customer: PreMigrationCustomer = {
      id: 'c1',
      tenantId: 'tenant-1',
      customerGroupId: null,
      name: 'Budi',
      phone: '081234567890',
      discountType: 'PER_ITEM',
    };
    const result = runBackfill([customer], []);
    expect(result.quarantined).toHaveLength(1);
    expect(result.retained).toHaveLength(0);
  });

  it('example: group with null tenantId and customer has no tenantId → quarantined', () => {
    const group: CustomerGroup = { id: 'grp-1', tenantId: null };
    const customer: PreMigrationCustomer = {
      id: 'c1',
      tenantId: null,
      customerGroupId: 'grp-1',
      name: 'Ani',
      phone: '082345678901',
      discountType: null,
    };
    const result = runBackfill([customer], [group]);
    expect(result.quarantined).toHaveLength(1);
    expect(result.retained).toHaveLength(0);
  });

  it('example: null name/phone/discountType filled with placeholders', () => {
    const group: CustomerGroup = { id: 'grp-1', tenantId: 'tenant-1' };
    const customer: PreMigrationCustomer = {
      id: 'c1',
      tenantId: null, // inherit from group
      customerGroupId: 'grp-1',
      name: null,
      phone: null,
      discountType: null,
    };
    const result = runBackfill([customer], [group]);
    expect(result.retained).toHaveLength(1);
    expect(result.retained[0].name).toBe('Pelanggan (backfill)');
    expect(result.retained[0].phone).toBe('0000000000');
    expect(result.retained[0].discountType).toBe('PER_FAKTUR');
    expect(result.retained[0].tenantId).toBe('tenant-1');
  });

  it('example: tenantId inherited from group when customer tenantId is null', () => {
    const group: CustomerGroup = { id: 'grp-1', tenantId: 'tenant-xyz' };
    const customer: PreMigrationCustomer = {
      id: 'c1',
      tenantId: null,
      customerGroupId: 'grp-1',
      name: 'Siti',
      phone: '081111111111',
      discountType: 'PER_ITEM',
    };
    const result = runBackfill([customer], [group]);
    expect(result.retained).toHaveLength(1);
    expect(result.retained[0].tenantId).toBe('tenant-xyz');
  });

  it('example: codes assigned sequentially per tenant starting from PL0001', () => {
    const group: CustomerGroup = { id: 'grp-1', tenantId: 'tenant-1' };
    const customers: PreMigrationCustomer[] = [
      { id: 'c1', tenantId: 'tenant-1', customerGroupId: 'grp-1', name: 'A', phone: '081000000001', discountType: 'PER_ITEM' },
      { id: 'c2', tenantId: 'tenant-1', customerGroupId: 'grp-1', name: 'B', phone: '081000000002', discountType: 'PER_FAKTUR' },
      { id: 'c3', tenantId: 'tenant-1', customerGroupId: 'grp-1', name: 'C', phone: '081000000003', discountType: 'PER_ITEM' },
    ];
    const result = runBackfill(customers, [group]);
    expect(result.retained).toHaveLength(3);
    expect(result.retained[0].code).toBe('PL0001');
    expect(result.retained[1].code).toBe('PL0002');
    expect(result.retained[2].code).toBe('PL0003');
  });

  it('example: two tenants get independent PL code sequences', () => {
    const groups: CustomerGroup[] = [
      { id: 'grp-a', tenantId: 'tenant-a' },
      { id: 'grp-b', tenantId: 'tenant-b' },
    ];
    const customers: PreMigrationCustomer[] = [
      { id: 'c1', tenantId: 'tenant-a', customerGroupId: 'grp-a', name: 'A1', phone: '081000000001', discountType: 'PER_ITEM' },
      { id: 'c2', tenantId: 'tenant-b', customerGroupId: 'grp-b', name: 'B1', phone: '081000000002', discountType: 'PER_ITEM' },
      { id: 'c3', tenantId: 'tenant-a', customerGroupId: 'grp-a', name: 'A2', phone: '081000000003', discountType: 'PER_FAKTUR' },
    ];
    const result = runBackfill(customers, groups);
    expect(result.retained).toHaveLength(3);

    const tenantA = result.retained.filter((r) => r.tenantId === 'tenant-a');
    const tenantB = result.retained.filter((r) => r.tenantId === 'tenant-b');

    expect(tenantA.map((r) => r.code).sort()).toEqual(['PL0001', 'PL0002']);
    expect(tenantB.map((r) => r.code)).toEqual(['PL0001']);
  });

  it('example: row count before = retained + quarantined (mixed dataset)', () => {
    const groups: CustomerGroup[] = [
      { id: 'grp-valid', tenantId: 'tenant-1' },
      { id: 'grp-no-tenant', tenantId: null },
    ];
    const customers: PreMigrationCustomer[] = [
      { id: 'c1', tenantId: null, customerGroupId: 'grp-valid', name: 'Valid', phone: '081000000001', discountType: 'PER_ITEM' },
      { id: 'c2', tenantId: null, customerGroupId: 'grp-no-tenant', name: null, phone: null, discountType: null },
      { id: 'c3', tenantId: null, customerGroupId: null, name: 'No group', phone: '081000000003', discountType: 'PER_FAKTUR' },
      { id: 'c4', tenantId: null, customerGroupId: 'grp-missing', name: null, phone: null, discountType: null },
      { id: 'c5', tenantId: 'tenant-1', customerGroupId: 'grp-valid', name: 'Direct', phone: '081000000005', discountType: 'PER_ITEM' },
    ];
    const result = runBackfill(customers, groups);
    expect(result.retained.length + result.quarantined.length).toBe(customers.length);
    // c1 (inherits tenant from grp-valid) + c5 (has own tenantId, valid group)
    expect(result.retained).toHaveLength(2);
    // c2 (grp has null tenantId), c3 (null group), c4 (missing group)
    expect(result.quarantined).toHaveLength(3);
  });
});
