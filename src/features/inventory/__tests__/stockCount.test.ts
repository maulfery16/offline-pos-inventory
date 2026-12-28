import { describe, expect, it } from 'vitest';
import {
  MAX_STOCK_COUNT_ROWS,
  makeDocumentNumber,
  stockCountPayloadSchema,
  stockCountDateStamp,
} from '.././stockCount';

const REQ = '99999999-9999-4999-8999-999999999999';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const BATCH_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_BATCH_ID = '33333333-3333-4333-8333-333333333333';

const row = (overrides: Record<string, unknown> = {}) => ({
  productId: PRODUCT_ID,
  batchId: BATCH_ID,
  systemQty: 10,
  physicalQty: 10,
  ...overrides,
});

describe('stockCountPayloadSchema', () => {
  it('accepts a counted row whose physical matches system without a reason', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ, rows: [row()] });
    expect(result.success).toBe(true);
  });

  it('accepts a batch found on the shelf that has no system record yet', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      rows: [
        row({
          batchId: null,
          batchNumber: 'B-999',
          systemQty: 0,
          physicalQty: 4,
          reason: 'opname_mismatch',
        }),
      ],
    });
    expect(result.success).toBe(true);
  });

  it('rejects a new batch pretending to carry system stock', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      rows: [row({ batchId: null, systemQty: 5, physicalQty: 5 })],
    });
    expect(result.success).toBe(false);
  });

  it('requires a reason when physical differs from system', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      rows: [row({ physicalQty: 7 })],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        'Alasan wajib dipilih untuk baris yang berselisih',
      );
    }
  });

  it('rejects a negative physical count', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      rows: [row({ physicalQty: -1, reason: 'opname_mismatch' })],
    });
    expect(result.success).toBe(false);
  });

  it('rejects the same batch counted twice', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      rows: [row(), row()],
    });
    expect(result.success).toBe(false);
  });

  it('rejects two new batches for the same product in one submission', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      rows: [
        row({ batchId: null, systemQty: 0, physicalQty: 2, reason: 'opname_mismatch' }),
        row({ batchId: null, systemQty: 0, physicalQty: 3, reason: 'opname_mismatch' }),
      ],
    });
    expect(result.success).toBe(false);
  });

  it('accepts distinct batches of the same product', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      rows: [row(), row({ batchId: OTHER_BATCH_ID, systemQty: 0, physicalQty: 2, reason: 'opname_mismatch' })],
    });
    expect(result.success).toBe(true);
  });

  it('rejects an empty count', () => {
    expect(stockCountPayloadSchema.safeParse({ requestId: REQ, rows: [] }).success).toBe(false);
  });

  it('rejects more rows than the server can post in one transaction', () => {
    const rows = Array.from({ length: MAX_STOCK_COUNT_ROWS + 1 }, (_, i) =>
      row({ batchId: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}` }),
    );
    expect(stockCountPayloadSchema.safeParse({ requestId: REQ, rows }).success).toBe(false);
  });

  it('rejects an unreadable counted date', () => {
    const result = stockCountPayloadSchema.safeParse({ requestId: REQ,
      countedDate: '12-12-2026',
      rows: [row()],
    });
    expect(result.success).toBe(false);
  });
});

describe('stockCountDateStamp', () => {
  it('uses the Jakarta calendar day, not UTC', () => {
    expect(stockCountDateStamp(new Date('2026-12-11T18:00:00.000Z'))).toBe('20261212');
  });
});

describe('makeDocumentNumber', () => {
  it('is human-readable and carries the count date', () => {
    expect(makeDocumentNumber(new Date('2026-12-12T03:00:00.000Z'), 'a1b2c3')).toBe(
      'OPN-20261212-A1B2C3',
    );
  });
});
