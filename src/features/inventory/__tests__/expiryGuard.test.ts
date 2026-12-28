import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { checkProductExpiry, type ExpiryBatch } from '.././expiryGuard';

const now = new Date();
const expiredByDateBatch = fc.record({
  productId: fc.constant('p1'),
  expiryDate: fc.constant(new Date('2020-01-01T00:00:00+07:00')),
  isBlocked: fc.constant(false),
});
const blockedBatch = fc.record({
  productId: fc.constant('p1'),
  expiryDate: fc.option(fc.date({ noInvalidDate: true }), { nil: null }),
  isBlocked: fc.constant(true),
});
const expiredOrBlockedBatch = fc.oneof(expiredByDateBatch, blockedBatch);
const validBatch = fc.record({
  productId: fc.constant('p1'),
  expiryDate: fc.constant(new Date(now.getTime() + 60 * 60 * 1000)),
  isBlocked: fc.constant(false),
});
describe('checkProductExpiry pure', () => {
  it('blocks when all batches are expired or blocked', () => {
    fc.assert(
      fc.property(fc.array(expiredOrBlockedBatch, { minLength: 1, maxLength: 10 }), (batches) => {
        expect(checkProductExpiry('p1', batches, undefined, now).status).toBe('blocked');
      }),
      { numRuns: 50 },
    );
  });

  it('never blocks when at least one valid batch exists', () => {
    fc.assert(
      fc.property(
        fc.array(validBatch, { minLength: 1, maxLength: 5 }),
        fc.array(expiredOrBlockedBatch, { minLength: 0, maxLength: 5 }),
        (valid, expired) => {
          const result = checkProductExpiry('p1', [...valid, ...expired], undefined, now);
          expect(result.status).not.toBe('blocked');
        },
      ),
      { numRuns: 50 },
    );
  });

  it('returns ok for all valid batches and null-expiry batches', () => {
    expect(checkProductExpiry('p1', [{ productId: 'p1', expiryDate: null, isBlocked: false }], undefined, now).status).toBe('ok');
    expect(checkProductExpiry('p1', [{ productId: 'p1', expiryDate: new Date(now.getTime() + 86400000), isBlocked: false }], undefined, now).status).toBe('ok');
  });

  it('ignores depleted batches when currentQty is provided', () => {
    const batches: ExpiryBatch[] = [
      { productId: 'p1', expiryDate: new Date('2020-01-01T00:00:00+07:00'), isBlocked: false, currentQty: 0 },
      { productId: 'p1', expiryDate: new Date(now.getTime() + 86400000), isBlocked: false, currentQty: 5 },
    ];
    expect(checkProductExpiry('p1', batches, undefined, now).status).toBe('ok');
    expect(
      checkProductExpiry('p1', [{ productId: 'p1', expiryDate: new Date('2020-01-01T00:00:00+07:00'), isBlocked: false, currentQty: 0 }], undefined, now).status,
    ).toBe('ok');
  });

  it('returns warning when some batches are expired and some valid', () => {
    const batches: ExpiryBatch[] = [
      { productId: 'p1', expiryDate: new Date('2020-01-01T00:00:00+07:00'), isBlocked: false },
      { productId: 'p1', expiryDate: new Date(now.getTime() + 86400000), isBlocked: false },
    ];
    expect(checkProductExpiry('p1', batches, undefined, now).status).toBe('warning');
  });

  it('returns ok when no batches and skips service/non-inventory items', () => {
    expect(checkProductExpiry('p1', [], undefined, now).status).toBe('ok');
    expect(
      checkProductExpiry('p1', [{ productId: 'p1', expiryDate: new Date('2000-01-01'), isBlocked: true }], 'SRV', now).status,
    ).toBe('ok');
    expect(
      checkProductExpiry('p1', [{ productId: 'p1', expiryDate: new Date('2000-01-01'), isBlocked: true }], 'NON-INV', now).status,
    ).toBe('ok');
  });

  it('fails safe on unreadable date and still sells today and max-date batches', () => {
    expect(
      checkProductExpiry('p1', [{ productId: 'p1', expiryDate: new Date(Number.NaN), isBlocked: false }], undefined, now).status,
    ).toBe('blocked');
    const today = new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    expect(
      checkProductExpiry('p1', [{ productId: 'p1', expiryDate: new Date(`${today}T00:00:00+07:00`), isBlocked: false }], undefined, now).status,
    ).toBe('ok');
    expect(
      checkProductExpiry(
        'p1',
        [
          { productId: 'p1', expiryDate: new Date(now.getTime() + 86400000), isBlocked: false },
          { productId: 'p1', expiryDate: new Date('+275760-09-12T17:00:00.001Z'), isBlocked: true },
        ],
        undefined,
        now,
      ).status,
    ).not.toBe('blocked');
  });
});
