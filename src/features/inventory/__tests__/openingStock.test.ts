import { describe, expect, it } from 'vitest';
import { openingStockPayloadSchema } from '.././openingStock';

const REQ = '99999999-9999-4999-8999-999999999999';
const PRODUCT_A = '11111111-1111-4111-8111-111111111111';
const PRODUCT_B = '55555555-5555-4555-8555-555555555555';

const row = (overrides: Record<string, unknown> = {}) => ({
  productId: PRODUCT_A,
  qty: 10,
  unitCost: 5000,
  batchNumber: 'B-1',
  ...overrides,
});

describe('openingStockPayloadSchema', () => {
  it('accepts an opening balance row', () => {
    expect(openingStockPayloadSchema.safeParse({ requestId: REQ, rows: [row()] }).success).toBe(true);
  });

  it('rejects a row without qty', () => {
    expect(
      openingStockPayloadSchema.safeParse({ requestId: REQ, rows: [row({ qty: 0 })] }).success,
    ).toBe(false);
  });

  it('rejects a negative cost', () => {
    expect(
      openingStockPayloadSchema.safeParse({ requestId: REQ, rows: [row({ unitCost: -1 })] }).success,
    ).toBe(false);
  });

  it('rejects the same product and batch twice', () => {
    expect(
      openingStockPayloadSchema.safeParse({ requestId: REQ,
        rows: [row(), row({ qty: 3 })],
      }).success,
    ).toBe(false);
  });

  it('allows the same product with different batch numbers', () => {
    expect(
      openingStockPayloadSchema.safeParse({ requestId: REQ,
        rows: [row(), row({ batchNumber: 'B-2', qty: 4 })],
      }).success,
    ).toBe(true);
  });

  it('allows different products', () => {
    expect(
      openingStockPayloadSchema.safeParse({ requestId: REQ,
        rows: [row(), row({ productId: PRODUCT_B, batchNumber: 'B-2' })],
      }).success,
    ).toBe(true);
  });
});
