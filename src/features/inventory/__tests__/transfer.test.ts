import { describe, expect, it } from 'vitest';
import { stockTransferPayloadSchema } from '.././transfer';

const BATCH_A = '22222222-2222-4222-8222-222222222222';
const BATCH_B = '33333333-3333-4333-8333-333333333333';
const BRANCH = '44444444-4444-4444-8444-444444444444';

const payload = (rows: unknown[] = [{ batchId: BATCH_A, qty: 2 }]) => ({
  requestId: '99999999-9999-4999-8999-999999999999',
  toBranchId: BRANCH,
  rows,
});

describe('stockTransferPayloadSchema', () => {
  it('accepts a batch transfer', () => {
    expect(stockTransferPayloadSchema.safeParse(payload()).success).toBe(true);
  });

  it('rejects zero qty', () => {
    expect(
      stockTransferPayloadSchema.safeParse(payload([{ batchId: BATCH_A, qty: 0 }])).success,
    ).toBe(false);
  });

  it('rejects the same batch twice', () => {
    expect(
      stockTransferPayloadSchema.safeParse(
        payload([
          { batchId: BATCH_A, qty: 1 },
          { batchId: BATCH_A, qty: 2 },
        ]),
      ).success,
    ).toBe(false);
  });

  it('accepts distinct batches', () => {
    expect(
      stockTransferPayloadSchema.safeParse(
        payload([
          { batchId: BATCH_A, qty: 1 },
          { batchId: BATCH_B, qty: 2 },
        ]),
      ).success,
    ).toBe(true);
  });

  it('rejects an invalid destination branch', () => {
    expect(
      stockTransferPayloadSchema.safeParse({ ...payload(), toBranchId: 'x' }).success,
    ).toBe(false);
  });
});
