import { describe, expect, it } from 'vitest';
import { stockOutPayloadSchema } from '.././stockOut';

const BATCH_A = '22222222-2222-4222-8222-222222222222';
const BATCH_B = '33333333-3333-4333-8333-333333333333';

const payload = (overrides: Record<string, unknown> = {}) => ({
  requestId: '99999999-9999-4999-8999-999999999999',
  reason: 'damaged',
  rows: [{ batchId: BATCH_A, qty: 1 }],
  ...overrides,
});

describe('stockOutPayloadSchema', () => {
  it('accepts a damaged write-off', () => {
    expect(stockOutPayloadSchema.safeParse(payload()).success).toBe(true);
  });

  it('rejects a zero quantity', () => {
    expect(
      stockOutPayloadSchema.safeParse(payload({ rows: [{ batchId: BATCH_A, qty: 0 }] })).success,
    ).toBe(false);
  });

  it('rejects a fractional quantity', () => {
    expect(
      stockOutPayloadSchema.safeParse(payload({ rows: [{ batchId: BATCH_A, qty: 1.5 }] })).success,
    ).toBe(false);
  });

  it('rejects an unknown reason', () => {
    expect(stockOutPayloadSchema.safeParse(payload({ reason: 'sold' })).success).toBe(false);
  });

  it('rejects the same batch twice', () => {
    expect(
      stockOutPayloadSchema.safeParse(
        payload({
          rows: [
            { batchId: BATCH_A, qty: 1 },
            { batchId: BATCH_A, qty: 2 },
          ],
        }),
      ).success,
    ).toBe(false);
  });

  it('accepts two different batches', () => {
    expect(
      stockOutPayloadSchema.safeParse(
        payload({
          rows: [
            { batchId: BATCH_A, qty: 1 },
            { batchId: BATCH_B, qty: 2, note: 'kemasan penyok' },
          ],
        }),
      ).success,
    ).toBe(true);
  });

  it('rejects an empty write-off', () => {
    expect(stockOutPayloadSchema.safeParse(payload({ rows: [] })).success).toBe(false);
  });

  it('rejects an unreadable document date', () => {
    expect(stockOutPayloadSchema.safeParse(payload({ outDate: '12-12-2026' })).success).toBe(false);
  });
});
