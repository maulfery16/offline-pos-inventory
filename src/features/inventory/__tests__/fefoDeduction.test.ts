/**
 * Feature: master-data-products-revamp, Tasks 7.4–7.6
 * FEFO deduction: itemType skip/apply rules.
 */
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { applyFefoDeduction, type FefoBatch } from '.././fefoDeduction';

const batch = (id: string, currentQty: number, unitCost = 1000): FefoBatch => ({
  id,
  currentQty,
  unitCost,
});

const sum = (rows: { qtyDeducted: number }[]) =>
  rows.reduce((acc, r) => acc + r.qtyDeducted, 0);

describe('applyFefoDeduction', () => {
  it('returns no deductions for SRV', () => {
    expect(
      applyFefoDeduction({ itemType: 'SRV' }, 5, [batch('b1', 100)]),
    ).toEqual([]);
  });

  it('returns no deductions for NON-INV', () => {
    expect(
      applyFefoDeduction({ itemType: 'NON-INV' }, 5, [batch('b1', 100)]),
    ).toEqual([]);
  });

  it('deducts earliest batch first and splits across batches', () => {
    const result = applyFefoDeduction({ itemType: 'INV' }, 7, [
      batch('b1', 3),
      batch('b2', 10),
    ]);
    expect(result).toEqual([
      { batchId: 'b1', qtyDeducted: 3, costApplied: 1000 },
      { batchId: 'b2', qtyDeducted: 4, costApplied: 1000 },
    ]);
  });

  it('skips batches with zero or negative stock', () => {
    const result = applyFefoDeduction({ itemType: 'ASM' }, 4, [
      batch('b1', 0),
      batch('b2', -2),
      batch('b3', 10),
    ]);
    expect(result).toEqual([{ batchId: 'b3', qtyDeducted: 4, costApplied: 1000 }]);
  });

  it('returns partial deductions when stock is insufficient', () => {
    expect(sum(applyFefoDeduction({ itemType: 'INV' }, 10, [batch('b1', 4)]))).toBe(4);
  });
});

const randomBatches = fc.array(
  fc.record({
    id: fc.uuid(),
    currentQty: fc.integer({ min: 0, max: 500 }),
    unitCost: fc.integer({ min: 0, max: 100_000 }),
  }),
  { maxLength: 6 },
);

// Feature: master-data-products-revamp, Property 1: SRV/NON-INV skip FEFO deduction
describe('Property 1 — SRV/NON-INV skip FEFO deduction', () => {
  it('never produces ledger entries', () => {
    fc.assert(
      fc.property(
        fc.record({
          itemType: fc.constantFrom('SRV', 'NON-INV'),
          qty: fc.integer({ min: 1, max: 1000 }),
          batches: randomBatches,
        }),
        ({ itemType, qty, batches }) => {
          expect(applyFefoDeduction({ itemType }, qty, batches)).toEqual([]);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// Feature: master-data-products-revamp, Property 2: INV/ASM apply FEFO deduction
describe('Property 2 — INV/ASM apply FEFO deduction', () => {
  it('deducts exactly the sold quantity when stock is sufficient', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('INV', 'ASM'),
        fc.integer({ min: 1, max: 1000 }),
        randomBatches,
        (itemType, qty, batches) => {
          const totalStock = batches.reduce((acc, b) => acc + b.currentQty, 0);
          fc.pre(totalStock >= qty);

          const result = applyFefoDeduction({ itemType }, qty, batches);

          expect(sum(result)).toBe(qty);
          // Never deduct more than a batch holds.
          for (const row of result) {
            const source = batches.find((b) => b.id === row.batchId);
            expect(row.qtyDeducted).toBeLessThanOrEqual(source?.currentQty ?? 0);
            expect(row.qtyDeducted).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
