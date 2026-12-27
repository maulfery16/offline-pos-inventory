import { describe, expect, it } from 'vitest';
import { recordPriceChange, shouldRecordPriceChange } from '../priceHistory';

describe('shouldRecordPriceChange', () => {
  it('ignores identical prices after rounding', () => {
    expect(shouldRecordPriceChange(10000, 10000)).toBe(false);
    expect(shouldRecordPriceChange(10000, 10000.004)).toBe(false);
  });

  it('detects a real price change', () => {
    expect(shouldRecordPriceChange(10000, 10001)).toBe(true);
    expect(shouldRecordPriceChange(0, 5000)).toBe(true);
    expect(shouldRecordPriceChange(5000, 0)).toBe(true);
  });
});

describe('recordPriceChange', () => {
  it('skips the insert when the price is unchanged', async () => {
    let called = 0;
    const tx = { priceHistory: { create: async () => { called += 1; } } };
    const wrote = await recordPriceChange(tx, {
      tenantId: 't1',
      branchId: 'b1',
      productId: 'p1',
      oldPrice: 10000,
      newPrice: 10000,
      source: 'edit',
    });
    expect(wrote).toBe(false);
    expect(called).toBe(0);
  });

  it('inserts rounded prices when changed', async () => {
    let inserted: Record<string, unknown> | null = null;
    const tx = {
      priceHistory: {
        create: async (args: unknown) => {
          inserted = (args as { data: Record<string, unknown> }).data;
        },
      },
    };
    const wrote = await recordPriceChange(tx, {
      tenantId: 't1',
      branchId: 'b1',
      productId: 'p1',
      oldPrice: 10000,
      newPrice: 12500.555,
      source: 'inbound',
      referenceId: 'r1',
      referenceLabel: 'INV-1',
      changedBy: 'Admin',
    });
    expect(wrote).toBe(true);
    expect(inserted).toMatchObject({
      tenantId: 't1',
      branchId: 'b1',
      productId: 'p1',
      oldPrice: 10000,
      newPrice: 12500.56,
      source: 'inbound',
      referenceId: 'r1',
      referenceLabel: 'INV-1',
      changedBy: 'Admin',
    });
  });
});
