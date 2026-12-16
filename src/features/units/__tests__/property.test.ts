/**
 * Property-Based Tests — Master Data Satuan (Unit of Measure)
 *
 * Framework : vitest + fast-check
 * Scope     : Pure in-memory logic — no database, no Prisma, no WatermelonDB.
 * Minimum   : 100 iterations per property (fc.assert default is 100).
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

// ---------------------------------------------------------------------------
// Shared types used across properties
// ---------------------------------------------------------------------------

interface UnitRecord {
  id: string;
  tenantId: string;
  code: string;
  name: string | null;
  deletedAt: Date | null;
}

interface ProductRecord {
  id: string;
  tenantId: string;
  /** Free-text unit string (pre-migration value) */
  unit: string | null;
  /** FK resolved after migration */
  unitId: string | null;
  deletedAt: Date | null;
}

// ---------------------------------------------------------------------------
// Property 1 — Keunikan kode satuan per tenant
// ---------------------------------------------------------------------------
// Feature: master-data-satuan, Property 1: Keunikan kode satuan per tenant

/** In-memory "units store" for a single tenant. */
function makeUnitStore() {
  const store: Map<string, UnitRecord> = new Map(); // key = code.toLowerCase()
  let seq = 0;

  function create(tenantId: string, code: string): { ok: true; unit: UnitRecord } | { ok: false; error: 'DUPLICATE_CODE' } {
    const key = code.toLowerCase();
    if (store.has(key)) return { ok: false, error: 'DUPLICATE_CODE' };
    const unit: UnitRecord = { id: `unit-${++seq}`, tenantId, code, name: null, deletedAt: null };
    store.set(key, unit);
    return { ok: true, unit };
  }

  function count() { return store.size; }
  function has(code: string) { return store.has(code.toLowerCase()); }

  return { create, count, has };
}

describe('Property 1 — Keunikan kode satuan per tenant', () => {
  it('duplicate code (case-insensitive) is always rejected; unique code always succeeds', () => {
    fc.assert(
      fc.property(
        // Generate at least 2 codes so there is always at least one pair to check
        fc.array(fc.string({ minLength: 1, maxLength: 50 }), { minLength: 2, maxLength: 20 }),
        (codes) => {
          const store = makeUnitStore();
          const tenantId = 'tenant-1';
          const addedKeys = new Set<string>();

          for (const code of codes) {
            const key = code.toLowerCase();
            const result = store.create(tenantId, code);

            if (addedKeys.has(key)) {
              // Must be rejected — code already exists (case-insensitive)
              expect(result.ok).toBe(false);
              if (!result.ok) expect(result.error).toBe('DUPLICATE_CODE');
            } else {
              // Must succeed — first time seeing this key
              expect(result.ok).toBe(true);
              addedKeys.add(key);
            }
          }

          // Stored count must equal the number of distinct lowercase keys
          expect(store.count()).toBe(addedKeys.size);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('two tenants with the same code do not interfere', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }),
        (code) => {
          const storeA = makeUnitStore();
          const storeB = makeUnitStore();

          const resA1 = storeA.create('tenantA', code);
          const resB1 = storeB.create('tenantB', code);
          // Both succeed — different tenants
          expect(resA1.ok).toBe(true);
          expect(resB1.ok).toBe(true);

          // Second attempt in same tenant must fail
          const resA2 = storeA.create('tenantA', code);
          expect(resA2.ok).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 2 — Referential guard (soft delete blocked by active products)
// ---------------------------------------------------------------------------
// Feature: master-data-satuan, Property 2: Soft delete tidak memutus integritas referensial

function softDeleteUnit(
  unit: UnitRecord,
  products: ProductRecord[],
): { rejected: true; reason: string } | { rejected: false } {
  const activeRefs = products.filter(
    (p) => p.unitId === unit.id && p.deletedAt === null,
  ).length;

  if (activeRefs > 0) {
    return { rejected: true, reason: `Unit masih digunakan oleh ${activeRefs} produk aktif` };
  }

  // Perform soft delete in-place
  unit.deletedAt = new Date();
  return { rejected: false };
}

describe('Property 2 — Referential guard', () => {
  it('soft delete is rejected when at least one active product references the unit', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        (productCount) => {
          const unit: UnitRecord = { id: 'u1', tenantId: 't1', code: 'pcs', name: null, deletedAt: null };

          const products: ProductRecord[] = Array.from({ length: productCount }, (_, i) => ({
            id: `p${i}`,
            tenantId: 't1',
            unit: 'pcs',
            unitId: 'u1',
            deletedAt: null, // all active
          }));

          const result = softDeleteUnit(unit, products);

          expect(result.rejected).toBe(true);
          // Unit must remain non-deleted
          expect(unit.deletedAt).toBeNull();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('soft delete succeeds when no active product references the unit', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 }),
        (productCount) => {
          const unit: UnitRecord = { id: 'u1', tenantId: 't1', code: 'pcs', name: null, deletedAt: null };

          const products: ProductRecord[] = Array.from({ length: productCount }, (_, i) => ({
            id: `p${i}`,
            tenantId: 't1',
            unit: 'pcs',
            unitId: 'u1',
            deletedAt: new Date(), // all soft-deleted → not active
          }));

          const result = softDeleteUnit(unit, products);

          expect(result.rejected).toBe(false);
          expect(unit.deletedAt).not.toBeNull();
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 3 — Soft-deleted units never appear in active query
// ---------------------------------------------------------------------------
// Feature: master-data-satuan, Property 3: Unit yang dihapus tidak muncul di query aktif

function queryActiveUnits(units: UnitRecord[]): UnitRecord[] {
  return units.filter((u) => u.deletedAt === null);
}

describe('Property 3 — Soft delete tidak muncul di query aktif', () => {
  it('only units with deletedAt === null appear in active query results', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 10 }),
            tenantId: fc.constant('t1'),
            code: fc.string({ minLength: 1, maxLength: 20 }),
            name: fc.option(fc.string({ maxLength: 50 }), { nil: null }),
            // null means active; a number > 0 means soft-deleted (timestamp ms)
            deletedAt: fc.option(
              fc.date({ min: new Date('2020-01-01'), max: new Date('2030-01-01') }),
              { nil: null },
            ),
          }),
          { minLength: 0, maxLength: 20 },
        ).map((units) => units.map((unit, index) => ({ ...unit, id: `unit-${index}` }))),
        (units) => {
          const active = queryActiveUnits(units);

          for (const unit of active) {
            // Every returned unit must have deletedAt === null
            expect(unit.deletedAt).toBeNull();
          }

          for (const unit of units) {
            if (unit.deletedAt !== null) {
              // Soft-deleted unit must NOT appear in active results
              expect(active.find((u) => u.id === unit.id)).toBeUndefined();
            } else {
              // Non-deleted unit MUST appear in active results
              expect(active.find((u) => u.id === unit.id)).toBeDefined();
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 4 — Idempotency seed data
// ---------------------------------------------------------------------------
// Feature: master-data-satuan, Property 4: Idempotency seed data

const SEED_UNITS = [
  { code: 'PCS',    name: 'Pieces / Satuan' },
  { code: 'LUSIN',  name: 'Lusin (12 pcs)' },
  { code: 'KARTON', name: 'Karton' },
  { code: 'KG',     name: 'Kilogram' },
  { code: 'GRAM',   name: 'Gram' },
  { code: 'LITER',  name: 'Liter' },
  { code: 'ML',     name: 'Mililiter' },
  { code: 'BOTOL',  name: 'Botol' },
  { code: 'PAK',    name: 'Pak / Paket' },
  { code: 'KODI',   name: 'Kodi (20 pcs)' },
] as const;

/** In-memory createSeedUnits that mirrors the skipDuplicates behaviour. */
function createSeedUnitsInMemory(
  store: Map<string, UnitRecord>,
  tenantId: string,
): void {
  let seq = store.size;
  for (const seed of SEED_UNITS) {
    const key = `${tenantId}::${seed.code}`;
    if (!store.has(key)) {
      store.set(key, {
        id: `seed-${++seq}`,
        tenantId,
        code: seed.code,
        name: seed.name,
        deletedAt: null,
      });
    }
  }
}

describe('Property 4 — Idempotency seed data', () => {
  it('running createSeedUnits N times always produces exactly 10 records per tenant', () => {
    fc.assert(
      fc.property(
        fc.uuid(),                           // tenantId
        fc.integer({ min: 2, max: 5 }),      // number of seed runs
        (tenantId, runs) => {
          const store = new Map<string, UnitRecord>();

          for (let i = 0; i < runs; i++) {
            createSeedUnitsInMemory(store, tenantId);
          }

          const tenantRecords = Array.from(store.values()).filter(
            (u) => u.tenantId === tenantId,
          );

          expect(tenantRecords).toHaveLength(SEED_UNITS.length); // exactly 10
        },
      ),
      { numRuns: 100 },
    );
  });

  it('two tenants each get exactly 10 independent seed records', () => {
    fc.assert(
      fc.property(
        fc.tuple(fc.uuid(), fc.uuid()).filter(([a, b]) => a !== b),
        ([tenantA, tenantB]) => {
          const store = new Map<string, UnitRecord>();

          createSeedUnitsInMemory(store, tenantA);
          createSeedUnitsInMemory(store, tenantA); // run twice — idempotent
          createSeedUnitsInMemory(store, tenantB);

          const countA = Array.from(store.values()).filter((u) => u.tenantId === tenantA).length;
          const countB = Array.from(store.values()).filter((u) => u.tenantId === tenantB).length;

          expect(countA).toBe(10);
          expect(countB).toBe(10);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 5 — Kelengkapan struktur sync push payload
// ---------------------------------------------------------------------------
// Feature: master-data-satuan, Property 5: Kelengkapan struktur sync push

interface SyncUnitRecord {
  id: string;
  code: string;
  name: string | null;
}

interface SyncUnitChanges {
  created: SyncUnitRecord[];
  updated: SyncUnitRecord[];
  deleted: string[];
}

interface SyncPushPayload {
  changes: {
    units: SyncUnitChanges;
  };
}

function buildSyncPushPayload(changes: SyncUnitChanges): SyncPushPayload {
  return {
    changes: {
      units: {
        created: changes.created,
        updated: changes.updated,
        deleted: changes.deleted,
      },
    },
  };
}

const syncRecordArb = fc.record<SyncUnitRecord>({
  id: fc.uuid(),
  code: fc.string({ minLength: 1, maxLength: 50 }),
  name: fc.option(fc.string({ maxLength: 100 }), { nil: null }),
});

describe('Property 5 — Kelengkapan struktur sync push', () => {
  it('sync push payload always has changes.units with created, updated, deleted arrays', () => {
    fc.assert(
      fc.property(
        fc.array(syncRecordArb, { maxLength: 10 }),  // created
        fc.array(syncRecordArb, { maxLength: 10 }),  // updated
        fc.array(fc.uuid(), { maxLength: 10 }),       // deleted IDs
        (created, updated, deleted) => {
          const payload = buildSyncPushPayload({ created, updated, deleted });

          // Structure must always have all three keys
          expect(payload.changes).toBeDefined();
          expect(payload.changes.units).toBeDefined();
          expect(Array.isArray(payload.changes.units.created)).toBe(true);
          expect(Array.isArray(payload.changes.units.updated)).toBe(true);
          expect(Array.isArray(payload.changes.units.deleted)).toBe(true);

          // Contents must match inputs exactly
          expect(payload.changes.units.created).toHaveLength(created.length);
          expect(payload.changes.units.updated).toHaveLength(updated.length);
          expect(payload.changes.units.deleted).toHaveLength(deleted.length);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('empty change arrays produce valid payload with all three empty arrays', () => {
    fc.assert(
      fc.property(
        fc.constant({ created: [], updated: [], deleted: [] } as SyncUnitChanges),
        (emptyChanges) => {
          const payload = buildSyncPushPayload(emptyChanges);
          expect(payload.changes.units.created).toEqual([]);
          expect(payload.changes.units.updated).toEqual([]);
          expect(payload.changes.units.deleted).toEqual([]);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 6 — Konsistensi data migration unit string ke FK
// ---------------------------------------------------------------------------
// Feature: master-data-satuan, Property 6: Konsistensi data migration unit string ke FK

interface MigrationUnit {
  id: string;
  tenantId: string;
  code: string; // already lowercase
}

interface MigrationProduct {
  id: string;
  tenantId: string;
  unit: string | null;
  unitId: string | null;
}

/**
 * Pure implementation of Stage 3 migration logic from migrate-unit-fk.ts.
 * Returns the updated products and any newly created units.
 */
function runMigrationStage3(
  products: MigrationProduct[],
  existingUnits: MigrationUnit[],
): { products: MigrationProduct[]; allUnits: MigrationUnit[] } {
  // Work with copies to avoid mutation of input
  const allUnits: MigrationUnit[] = [...existingUnits];
  const updated: MigrationProduct[] = products.map((p) => ({ ...p }));
  let seq = allUnits.length;

  for (const product of updated) {
    // Requirement 7.7 — skip NULL or empty unit string
    const rawUnit = product.unit?.trim() ?? '';
    if (!rawUnit) continue;

    const normalizedCode = rawUnit.toLowerCase();

    // Case-insensitive match within same tenant
    const match = allUnits.find(
      (u) => u.tenantId === product.tenantId && u.code.toLowerCase() === normalizedCode,
    );

    if (match) {
      product.unitId = match.id;
    } else {
      // Requirement 7.6 — create new unit with normalized lowercase code
      const newUnit: MigrationUnit = {
        id: `new-unit-${++seq}`,
        tenantId: product.tenantId,
        code: normalizedCode,
      };
      allUnits.push(newUnit);
      product.unitId = newUnit.id;
    }
  }

  return { products: updated, allUnits };
}

describe('Property 6 — Konsistensi data migration unit string ke FK', () => {
  const tenantId = 'tenant-migrate';

  const existingSeedUnits: MigrationUnit[] = SEED_UNITS.map((s, i) => ({
    id: `seed-${i}`,
    tenantId,
    code: s.code,
  }));

  it('every product with non-empty unit string gets a unitId pointing to a matching unit code', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record<MigrationProduct>({
            id: fc.uuid(),
            tenantId: fc.constant(tenantId),
            // Mix of null/empty and non-empty unit strings
            unit: fc.oneof(
              fc.constant(null),
              fc.constant(''),
              fc.string({ minLength: 1, maxLength: 30 }),
            ),
            unitId: fc.constant(null),
          }),
          { minLength: 0, maxLength: 20 },
        ),
        (products) => {
          const { products: migrated, allUnits } = runMigrationStage3(
            products,
            existingSeedUnits,
          );

          for (const product of migrated) {
            const rawUnit = product.unit?.trim() ?? '';

            if (!rawUnit) {
              // Null/empty: unitId must remain null (Requirement 7.7)
              expect(product.unitId).toBeNull();
            } else {
              // Non-empty: unitId must be set
              expect(product.unitId).not.toBeNull();

              const resolvedUnit = allUnits.find((u) => u.id === product.unitId);
              expect(resolvedUnit).toBeDefined();

              // The resolved unit's code must match case-insensitively (Requirement 7.5)
              expect(resolvedUnit!.code.toLowerCase()).toBe(rawUnit.toLowerCase());
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('existing seed units are preferred over creating new units', () => {
    fc.assert(
      fc.property(
        // Pick a code that exists in seed data (pcs, kg, liter, etc.) with random casing
        fc.oneof(
          fc.constant('pcs'), fc.constant('PCS'), fc.constant('Pcs'),
          fc.constant('kg'),  fc.constant('KG'),  fc.constant('Kg'),
          fc.constant('liter'), fc.constant('LITER'),
        ),
        (unitStr) => {
          const products: MigrationProduct[] = [
            { id: 'p1', tenantId, unit: unitStr, unitId: null },
          ];

          const { products: migrated, allUnits } = runMigrationStage3(
            products,
            existingSeedUnits,
          );

          const product = migrated[0];
          expect(product.unitId).not.toBeNull();

          const resolvedUnit = allUnits.find((u) => u.id === product.unitId);
          expect(resolvedUnit).toBeDefined();

          // Must have been matched to an existing seed unit (id starts with 'seed-')
          expect(resolvedUnit!.id).toMatch(/^seed-/);

          // Seed unit count must not grow (no new units created)
          const seedCount = allUnits.filter((u) => u.id.startsWith('seed-')).length;
          expect(seedCount).toBe(existingSeedUnits.length);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('unknown unit strings create new unit records with normalized lowercase code', () => {
    fc.assert(
      fc.property(
        // Generate strings that cannot match any seed code
        fc.string({ minLength: 10, maxLength: 30 }).filter(
          (s) => !SEED_UNITS.some((u) => u.code === s.toLowerCase().trim()),
        ),
        (unitStr) => {
          const products: MigrationProduct[] = [
            { id: 'p1', tenantId, unit: unitStr, unitId: null },
          ];

          const unitsBefore = existingSeedUnits.length;
          const { products: migrated, allUnits } = runMigrationStage3(
            products,
            existingSeedUnits,
          );

          expect(allUnits.length).toBe(unitsBefore + 1);

          const product = migrated[0];
          expect(product.unitId).not.toBeNull();

          const newUnit = allUnits.find((u) => u.id === product.unitId);
          expect(newUnit).toBeDefined();
          expect(newUnit!.code).toBe(unitStr.trim().toLowerCase());
        },
      ),
      { numRuns: 100 },
    );
  });
});
